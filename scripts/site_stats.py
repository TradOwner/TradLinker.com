"""Validation et affichage du compteur public, sans dependance externe."""

from datetime import date, datetime, timezone
import json
from pathlib import Path


APPLICATION_ID = "1323028790770798673"


def validate_stats(value):
    if not isinstance(value, dict) or value.get("schema_version") != 1:
        raise ValueError("Schema de statistiques inconnu")
    if value.get("application_id") != APPLICATION_ID:
        raise ValueError("Les statistiques ne concernent pas TradLinker")
    for field in ("server_count", "shard_count"):
        if type(value.get(field)) is not int or value[field] <= 0:
            raise ValueError(f"Compteur invalide : {field}")
    source = value.get("source")
    if source not in {"discord_gateway", "owner_report"}:
        raise ValueError("Source de statistiques inconnue")
    stamp = value.get("updated_at")
    if stamp is None and source == "owner_report":
        updated_at = None
    else:
        if not isinstance(stamp, str):
            raise ValueError("Date de statistiques absente")
        parsed = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            raise ValueError("La date doit preciser le fuseau horaire")
        updated_at = parsed.astimezone(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    # Liste explicite des seules donnees pouvant etre publiees sur Pages.
    clean = {
        "schema_version": 1,
        "application_id": APPLICATION_ID,
        "server_count": value["server_count"],
        "shard_count": value["shard_count"],
        "updated_at": updated_at,
        "source": source,
    }
    if source == "owner_report":
        clean["reported_on"] = date.fromisoformat(value["reported_on"]).isoformat()
    return clean


def load_stats(path):
    return validate_stats(json.loads(Path(path).read_text(encoding="utf-8")))


def format_count(count, lang):
    grouped = f"{count:,}"
    if lang == "hi":
        digits = str(count)
        tail, head = digits[-3:], digits[:-3]
        groups = []
        while head:
            groups.append(head[-2:])
            head = head[:-2]
        return ",".join(list(reversed(groups)) + [tail])
    if lang in {"ar", "fa"}:
        digits = "٠١٢٣٤٥٦٧٨٩" if lang == "ar" else "۰۱۲۳۴۵۶۷۸۹"
        return grouped.replace(",", "٬").translate(str.maketrans("0123456789", digits))
    if lang in {"de", "es", "id", "it", "nl", "pt", "tr"}:
        return grouped.replace(",", ".")
    if lang in {"cs", "fr", "hu", "pl", "ru", "uk"}:
        return grouped.replace(",", "\u202f")
    return grouped


def server_count_label(stats, lang, interface):
    return interface["serverCount"].format(count=format_count(stats["server_count"], lang))
