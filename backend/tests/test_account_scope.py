# ruff: noqa: E501
"""Tests for the account-scoped and currency-grouped report filters.

Covers the synthetic scenario from the account-scope feature spec: two
independent users, several accounts per user, internal transfers (same and
cross currency), and the guarantee that transfers never duplicate as income
or expense in either scope.
"""

from datetime import date
from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app import auth, models


def make_user(db: Session, email: str) -> models.User:
    user = models.User(email=email, password_hash=auth.hash_password("password-123"))
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def use_user(client: TestClient, user: models.User) -> None:
    client.headers["Authorization"] = f"Bearer {auth.issue_tokens(user)['access_token']}"


def make_account(
    db: Session, owner_id: int, name: str, currency: models.Currency
) -> models.Account:
    account = models.Account(
        owner_id=owner_id, name=name, currency=currency, opening_balance=Decimal("0")
    )
    db.add(account)
    db.commit()
    db.refresh(account)
    return account


def add_movement(
    db: Session,
    owner_id: int,
    *,
    account: models.Account,
    kind: models.TransactionKind,
    amount: str,
    description: str,
    destination: models.Account | None = None,
    destination_amount: str | None = None,
    purpose: models.TransferPurpose | None = None,
    posted_on: date = date(2026, 9, 10),
) -> models.Transaction:
    item = models.Transaction(
        owner_id=owner_id,
        date=posted_on,
        kind=kind,
        amount=Decimal(amount),
        description=description,
        account_id=account.id,
        destination_account_id=destination.id if destination else None,
        destination_amount=Decimal(destination_amount) if destination_amount else None,
        purpose=purpose,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


def test_section_20_synthetic_scenario(
    unauthenticated_client: TestClient, db: Session
) -> None:
    user_a = make_user(db, "a@example.com")
    user_b = make_user(db, "b@example.com")

    principal = make_account(db, user_a.id, "Cuenta principal UYU", models.Currency.UYU)
    prex = make_account(db, user_a.id, "Prex UY", models.Currency.UYU)
    usd = make_account(db, user_a.id, "Cuenta USD", models.Currency.USD)

    add_movement(
        db, user_a.id, account=principal, kind=models.TransactionKind.INCOME,
        amount="50000.00", description="Ingreso",
    )
    add_movement(
        db, user_a.id, account=principal, kind=models.TransactionKind.EXPENSE,
        amount="10000.00", description="Gasto",
    )
    add_movement(
        db, user_a.id, account=principal, kind=models.TransactionKind.TRANSFER,
        amount="5000.00", description="A Prex", destination=prex,
        destination_amount="5000.00", purpose=models.TransferPurpose.REGULAR,
    )
    add_movement(
        db, user_a.id, account=prex, kind=models.TransactionKind.EXPENSE,
        amount="2000.00", description="Gasto Prex",
    )
    add_movement(
        db, user_a.id, account=usd, kind=models.TransactionKind.INCOME,
        amount="300.00", description="Ingreso USD",
    )
    add_movement(
        db, user_a.id, account=usd, kind=models.TransactionKind.EXPENSE,
        amount="50.00", description="Gasto USD",
    )

    # Independent data for user B, must never leak into A's totals.
    use_user(unauthenticated_client, user_b)
    b_account = make_account(db, user_b.id, "Cuenta de B", models.Currency.UYU)
    add_movement(
        db, user_b.id, account=b_account, kind=models.TransactionKind.INCOME,
        amount="999999.00", description="Ingreso de B",
    )

    use_user(unauthenticated_client, user_a)

    principal_report = unauthenticated_client.get(
        f"/api/v1/reports/monthly?month=2026-09&account_id={principal.id}"
    ).json()
    assert principal_report["currency"] == "UYU"
    assert principal_report["income"] == "50000.00"
    assert principal_report["expenses"] == "10000.00"
    assert principal_report["net"] == "40000.00"

    prex_report = unauthenticated_client.get(
        f"/api/v1/reports/monthly?month=2026-09&account_id={prex.id}"
    ).json()
    assert prex_report["income"] == "0.00"
    assert prex_report["expenses"] == "2000.00"
    assert prex_report["net"] == "-2000.00"

    grouped_uyu = unauthenticated_client.get(
        "/api/v1/reports/monthly?month=2026-09&currency=UYU"
    ).json()
    assert grouped_uyu["income"] == "50000.00"
    assert grouped_uyu["expenses"] == "12000.00"
    assert grouped_uyu["net"] == "38000.00"

    grouped_usd = unauthenticated_client.get(
        "/api/v1/reports/monthly?month=2026-09&currency=USD"
    ).json()
    assert grouped_usd["income"] == "300.00"
    assert grouped_usd["expenses"] == "50.00"
    assert grouped_usd["net"] == "250.00"


def test_currency_without_accounts_returns_zeroed_report(
    client: TestClient,
) -> None:
    body = client.get("/api/v1/reports/monthly?month=2026-09&currency=UI").json()
    assert body["income"] == "0.00"
    assert body["expenses"] == "0.00"
    assert body["account_id"] is None
    assert body["currency"] == "UI"


def test_account_without_movements_returns_zeroed_report(
    client: TestClient, account: models.Account
) -> None:
    body = client.get(
        f"/api/v1/reports/monthly?month=2026-09&account_id={account.id}"
    ).json()
    assert body["income"] == "0.00"
    assert body["expenses"] == "0.00"
    assert body["account_id"] == account.id
    assert body["currency"] == account.currency.value


def test_foreign_account_id_is_rejected(
    unauthenticated_client: TestClient, db: Session
) -> None:
    owner = make_user(db, "owner2@example.com")
    attacker = make_user(db, "attacker2@example.com")
    owned_account = make_account(db, owner.id, "Privada", models.Currency.UYU)
    use_user(unauthenticated_client, attacker)
    response = unauthenticated_client.get(
        f"/api/v1/reports/monthly?month=2026-09&account_id={owned_account.id}"
    )
    assert response.status_code == 404
    history = unauthenticated_client.get(
        f"/api/v1/reports/history?months=3&account_id={owned_account.id}"
    )
    assert history.status_code == 404


def test_nonexistent_account_id_is_404(client: TestClient) -> None:
    assert (
        client.get("/api/v1/reports/monthly?month=2026-09&account_id=999999").status_code
        == 404
    )


def test_missing_scope_is_a_clear_422(client: TestClient) -> None:
    response = client.get("/api/v1/reports/monthly?month=2026-09")
    assert response.status_code == 422


def test_mismatched_currency_and_account_is_a_clear_422(
    client: TestClient, account: models.Account
) -> None:
    response = client.get(
        f"/api/v1/reports/monthly?month=2026-09&account_id={account.id}&currency=USD"
    )
    assert response.status_code == 422


def test_inactive_account_still_reports_its_history(
    client: TestClient, db: Session, account: models.Account
) -> None:
    add_movement(
        db, 1, account=account, kind=models.TransactionKind.EXPENSE,
        amount="15.00", description="Antes de desactivar",
    )
    account.is_active = False
    db.commit()
    body = client.get(
        f"/api/v1/reports/monthly?month=2026-09&account_id={account.id}"
    ).json()
    assert body["expenses"] == "15.00"


def test_history_report_supports_account_scope(
    client: TestClient, db: Session, account: models.Account
) -> None:
    today = date.today()
    add_movement(
        db, 1, account=account, kind=models.TransactionKind.EXPENSE,
        amount="12.34", description="Solo esta cuenta", posted_on=today,
    )
    other = make_account(db, 1, "Otra cuenta UYU", models.Currency.UYU)
    add_movement(
        db, 1, account=other, kind=models.TransactionKind.EXPENSE,
        amount="99.00", description="Otra cuenta", posted_on=today,
    )
    body = client.get(
        f"/api/v1/reports/history?months=2&account_id={account.id}"
    ).json()
    assert body["account_id"] == account.id
    assert body["months"][-1]["expenses"] == "12.34"

    grouped = client.get("/api/v1/reports/history?months=2&currency=UYU").json()
    assert grouped["months"][-1]["expenses"] == "111.34"


def test_cross_currency_transfer_amounts_are_not_mixed(
    client: TestClient, db: Session
) -> None:
    uyu_account = make_account(db, 1, "Origen UYU", models.Currency.UYU)
    usd_account = make_account(db, 1, "Destino USD", models.Currency.USD)
    add_movement(
        db, 1, account=uyu_account, kind=models.TransactionKind.TRANSFER,
        amount="4000.00", description="A dólares", destination=usd_account,
        destination_amount="100.00",
    )
    uyu_report = client.get(
        f"/api/v1/reports/monthly?month=2026-09&account_id={uyu_account.id}"
    ).json()
    usd_report = client.get(
        f"/api/v1/reports/monthly?month=2026-09&account_id={usd_account.id}"
    ).json()
    # Transfers are never income/expense for either side of the exchange.
    assert uyu_report["income"] == "0.00"
    assert uyu_report["expenses"] == "0.00"
    assert usd_report["income"] == "0.00"
    assert usd_report["expenses"] == "0.00"


def test_savings_purpose_transfer_counts_once_per_source_account(
    client: TestClient, db: Session
) -> None:
    checking = make_account(db, 1, "Cuenta corriente", models.Currency.UYU)
    savings = make_account(db, 1, "Caja de ahorro", models.Currency.UYU)
    add_movement(
        db, 1, account=checking, kind=models.TransactionKind.TRANSFER,
        amount="3000.00", description="Ahorro del mes", destination=savings,
        destination_amount="3000.00", purpose=models.TransferPurpose.SAVINGS,
    )
    account_scoped = client.get(
        f"/api/v1/reports/monthly?month=2026-09&account_id={checking.id}"
    ).json()
    grouped = client.get("/api/v1/reports/monthly?month=2026-09&currency=UYU").json()
    assert account_scoped["savings"] == "3000.00"
    assert grouped["savings"] == "3000.00"
    assert grouped["income"] == "0.00"
    assert grouped["expenses"] == "0.00"
