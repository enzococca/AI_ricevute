"""
Gestione delle conversioni di valuta con più fonti e fallback.
"""

import os
import time

import requests

from ..utils.api_keys import find_exchange_key

_UNSET = object()
HTTP_TIMEOUT = 10


class CurrencyConversionManager:
    """Gestisce le conversioni di valuta usando multiple fonti."""

    def __init__(self, processor, exchange_api_key=_UNSET, fixer_api_key=None):
        self.conversion_rates = {}
        self.sources = [
            self.try_exchangerate_api,
            self.try_forex_python,
            self.try_fixer_io,
            self.get_fallback_rate
        ]
        self.last_update = {}
        self.update_interval = 3600  # 1 ora
        self.logger = processor
        self.fixer_api_key = fixer_api_key or os.environ.get("FIXER_API_KEY")

        if exchange_api_key is _UNSET:
            try:
                exchange_api_key = find_exchange_key()
            except Exception as e:
                self.logger.log_action(f"Errore nel caricamento dell'API key di Exchange: {str(e)}")
                exchange_api_key = None
        self.exchange_api_key = exchange_api_key

        if self.exchange_api_key is None:
            self.logger.log_action("Exchange Rate API key non configurata. Verranno usate le altre fonti/fallback.")
        else:
            self.logger.log_action("Exchange Rate API key configurata con successo.")

    def get_fallback_rate(self, from_currency, to_currency):
        """Ottiene un tasso di fallback in caso di fallimento della richiesta online."""
        fallback_rates = {
            ('USD', 'EUR'): 0.85,
            ('EUR', 'USD'): 1.18,
            # Medio Oriente
            ('USD', 'AED'): 3.67,  # Dirham degli Emirati Arabi Uniti
            ('AED', 'USD'): 0.27,
            ('USD', 'SAR'): 3.75,  # Riyal Saudita
            ('SAR', 'USD'): 0.27,
            ('USD', 'OMR'): 0.38,  # Rial omanita
            ('OMR', 'USD'): 2.60,
            # Indonesia
            ('USD', 'IDR'): 14300.00,  # Rupia indonesiana
            ('IDR', 'USD'): 0.000070,
            # Asia Centrale
            ('USD', 'KZT'): 425.50,  # Tenge kazaco
            ('KZT', 'USD'): 0.0024,
            ('USD', 'UZS'): 10500.00,  # Sum uzbeko
            ('UZS', 'USD'): 0.000095,
            # Altre conversioni utili
            ('EUR', 'AED'): 4.32,
            ('AED', 'EUR'): 0.23,
            ('EUR', 'IDR'): 16900.00,
            ('IDR', 'EUR'): 0.000059,
            ('EUR', 'OMR'): 0.44,
            ('OMR', 'EUR'): 2.27,
        }

        if from_currency == to_currency:
            return 1.0

        rate = fallback_rates.get((from_currency, to_currency))
        if rate is not None:
            self.logger.log_action(f"Usato tasso di fallback: {rate} per {from_currency} a {to_currency}.")
        else:
            self.logger.log_action(f"Tasso di fallback non disponibile per la coppia {from_currency} a {to_currency}.")
        return rate

    def try_fixer_io(self, from_currency, to_currency):
        """Tenta di ottenere il tasso di cambio da fixer.io (richiede FIXER_API_KEY)."""
        if not self.fixer_api_key:
            return None

        url = "http://data.fixer.io/api/latest"
        params = {"access_key": self.fixer_api_key, "base": from_currency, "symbols": to_currency}

        try:
            response = requests.get(url, params=params, timeout=HTTP_TIMEOUT)
            response.raise_for_status()
            data = response.json()

            if data.get("success"):
                rate = data['rates'][to_currency]
                self.logger.log_action(f"Tasso ottenuto da fixer.io: {rate} per {from_currency} a {to_currency}.")
                return rate
            else:
                self.logger.log_action("Errore nella risposta di fixer.io.")
        except Exception as e:
            self.logger.log_action(f"Errore durante la richiesta a fixer.io: {str(e)}")
        return None

    def convert_currency(self, amount, from_currency, to_currency):
        """Converte la valuta usando il tasso appropriato."""
        try:
            rate = self.try_fixer_io(from_currency, to_currency)
            if rate is None:
                rate = self.get_fallback_rate(from_currency, to_currency)
                self.logger.log_action(f"Usando tasso di fallback per {from_currency} a {to_currency}: {rate}")
            else:
                self.logger.log_action(f"Usando tasso da fixer.io per {from_currency} a {to_currency}: {rate}")

            if rate is None:
                self.logger.log_action(f"Nessun tasso di conversione disponibile per {from_currency} a {to_currency}")
                return amount

            converted_amount = amount * rate
            self.logger.log_action(
                f"Conversione completata: {amount} {from_currency} = {converted_amount} {to_currency}")
            return converted_amount

        except Exception as e:
            self.logger.log_action(f"Errore nella conversione: {str(e)}")
            return amount

    async def get_conversion_rate(self, from_currency: str, to_currency: str = "EUR"):
        """Ottiene il tasso di conversione dalla fonte più affidabile disponibile (con cache)."""
        import asyncio
        try:
            key = f"{from_currency}_{to_currency}"
            current_time = time.time()

            if (key in self.conversion_rates and
                    current_time - self.last_update.get(key, 0) < self.update_interval):
                return self.conversion_rates[key]

            for source in self.sources:
                try:
                    result = source(from_currency, to_currency)
                    if asyncio.iscoroutine(result):
                        result = await result
                    if isinstance(result, tuple):
                        rate, source_name = result
                    else:
                        rate, source_name = result, source.__name__
                    if rate:
                        self.conversion_rates[key] = {
                            "rate": rate,
                            "source": source_name,
                            "timestamp": current_time
                        }
                        self.last_update[key] = current_time
                        return self.conversion_rates[key]
                except Exception:
                    continue

            raise ValueError(f"Nessuna fonte disponibile per la conversione {from_currency} -> {to_currency}")

        except Exception as e:
            print(f"Errore nella conversione valuta: {str(e)}")
            return None

    async def try_exchangerate_api(self, from_currency: str, to_currency: str) -> tuple:
        """Prova a usare ExchangeRate-API."""
        if not self.exchange_api_key:
            self.logger.log_action("Exchange Rate API non configurata, salto questo metodo.")
            return None, None

        try:
            import aiohttp
            timeout = aiohttp.ClientTimeout(total=HTTP_TIMEOUT)
            async with aiohttp.ClientSession(timeout=timeout) as session:
                url = f"https://v6.exchangerate-api.com/v6/{self.exchange_api_key}/pair/{from_currency}/{to_currency}"
                async with session.get(url) as response:
                    if response.status == 200:
                        data = await response.json()
                        if 'conversion_rate' in data:
                            rate = data['conversion_rate']
                            self.logger.log_action(
                                f"ExchangeRate API: trovato tasso {rate} per {from_currency} a {to_currency}")
                            return rate, "ExchangeRate-API"
                    else:
                        self.logger.log_action(f"ExchangeRate API: errore {response.status}")
        except Exception as e:
            self.logger.log_action(f"Errore ExchangeRate API: {str(e)}")
        return None, None

    async def try_forex_python(self, from_currency: str, to_currency: str) -> tuple:
        """Prova a usare Forex-Python."""
        try:
            from forex_python.converter import CurrencyRates
            rate = CurrencyRates().get_rate(from_currency, to_currency)
            return rate, "Forex-Python"
        except Exception:
            return None, None
