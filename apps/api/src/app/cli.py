from __future__ import annotations

import argparse
import getpass
import json
import logging
import os
import sys
from pathlib import Path

from email_validator import EmailNotValidError, validate_email

from app import accounts, bucket, catalog, worker
from app.config import get_settings
from app.db import session_factory
from app.models import MediaKind, Role
from app.storage import get_storage

CATALOG = Path(__file__).with_name("catalogo.json")


def main() -> int:
    parser = argparse.ArgumentParser(prog="media", description="Tareas de administración")
    commands = parser.add_subparsers(dest="command", required=True)
    work = commands.add_parser("worker", help="Convierte los archivos que se suben")
    work.add_argument("--hasta-terminar", action="store_true", help="Convierte lo que hay y sale")
    work.add_argument("--solo", choices=["audio", "video"], help="Deja lo demás para otro proceso")
    commands.add_parser(
        "preparar-almacenamiento", help="Deja listo el bucket y prueba que funcione con la web"
    )
    commands.add_parser("invitar", help="Crea un enlace de invitación")
    catalog_command = commands.add_parser(
        "importar-catalogo", help="Trae música y videos libres de Wikimedia Commons"
    )
    catalog_command.add_argument("--archivo", type=Path, default=CATALOG)
    admin = commands.add_parser("crear-admin", help="Crea la primera cuenta")
    admin.add_argument("--email", required=True)
    admin.add_argument("--nombre", required=True)
    args = parser.parse_args()
    if args.command == "crear-admin":
        try:  # La misma regla que usa el inicio de sesión: si no, la cuenta no podría entrar.
            validate_email(args.email, check_deliverability=False)
        except EmailNotValidError:
            parser.error(f"El email {args.email} no es válido.")

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    settings = get_settings()

    if args.command == "worker":
        try:
            only = MediaKind(args.solo) if args.solo else None
            run = worker.run_until_done if args.hasta_terminar else worker.run_forever
            run(session_factory(), get_storage(), settings, only)
            return 0
        except KeyboardInterrupt:
            return 0
    if args.command == "preparar-almacenamiento":
        if settings.storage != "s3":
            parser.error("Falta APP_STORAGE=s3 y las claves del almacenamiento.")
        return 0 if bucket.prepare(settings) else 1
    with session_factory()() as db:
        if args.command == "invitar":
            url, invite = accounts.create_invite(db, settings, None)
            print(url)
            print(f"Vence el {invite.expires_at:%d/%m/%Y}")
            return 0
        if args.command == "importar-catalogo":
            entries = json.loads(args.archivo.read_text())
            for line in catalog.import_catalog(db, get_storage(), settings, entries):
                print(line, flush=True)
            return 0
        password = os.environ.get("APP_ADMIN_PASSWORD") or getpass.getpass("Contraseña: ")
        if len(password) < 10:
            print("La contraseña tiene que tener al menos 10 caracteres.", file=sys.stderr)
            return 1
        try:
            accounts.create_user(
                db, email=args.email, name=args.nombre, password=password, role=Role.ADMIN
            )
        except accounts.AccountError as error:
            print(error, file=sys.stderr)
            return 1
        db.commit()
        print("Cuenta creada.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
