"""Normalizzazione dei codici valuta restituiti dal modello."""

CURRENCY_ALIASES = {
    "RO": "OMR", "R.O.": "OMR", "RIAL": "OMR", "OMANI RIAL": "OMR",
    "€": "EUR", "EURO": "EUR", "EUROS": "EUR",
    "$": "USD", "US$": "USD", "DOLLAR": "USD",
    "£": "GBP",
    "DHS": "AED", "DH": "AED", "DIRHAM": "AED",
    "SR": "SAR",
    "RP": "IDR",
}


def normalize_currency(currency) -> str:
    code = str(currency or "").upper().strip()
    return CURRENCY_ALIASES.get(code, code)
