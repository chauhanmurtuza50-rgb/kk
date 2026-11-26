#!/usr/bin/env python3
"""Syntax-validate KK Chicken migration SQL with the real Postgres parser (pglast)."""
import sys
from pathlib import Path

from pglast import parse_sql
from pglast.parser import ParseError

MIGRATIONS = Path("/home/z/my-project/kk-chicken/supabase/migrations")

ok = True
for f in sorted(MIGRATIONS.glob("*.sql")):
    sql = f.read_text()
    try:
        stmts = parse_sql(sql)
        print(f"OK    {f.name}: {len(stmts)} statements parsed")
    except ParseError as e:
        ok = False
        loc = getattr(e, "location", None)
        context = ""
        if loc is not None:
            start = max(0, loc - 80)
            context = sql[start : loc + 80].replace("\n", "\\n")
        print(f"FAIL  {f.name}: {e}")
        print(f"      near: ...{context}...")

# Sanity checks: expected objects present
checks = {
    "0001_schema.sql": [
        "create table public.profiles",
        "create table public.products",
        "create table public.delivery_areas",
        "create table public.delivery_slots",
        "create table public.store_settings",
        "create table public.orders",
        "create table public.delivery_quotes",
        "create table public.order_items",
        "create table public.payments",
        "create table public.notification_logs",
    ],
    "0002_rls.sql": [
        "enable row level security",
        "create policy",
    ],
}
for fname, needles in checks.items():
    text = (MIGRATIONS / fname).read_text().lower()
    for n in needles:
        if n.lower() not in text:
            ok = False
            print(f"MISSING in {fname}: {n}")

rls_text = (MIGRATIONS / "0002_rls.sql").read_text().lower()
n_policies = rls_text.count("create policy")
print(f"Policies in 0002_rls.sql: {n_policies} (expect 16)")
if n_policies != 16:
    ok = False

print("\nRESULT:", "ALL CHECKS PASSED" if ok else "VALIDATION FAILED")
sys.exit(0 if ok else 1)
