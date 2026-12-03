import type { ProviderError } from '../integrations/types';

/** Only allowlisted status metadata is exposed; upstream bodies may contain secrets. */
export function providerFailure(error: ProviderError): { status: number; code: string; message: string } {
  if (error.provider === 'garmin') {
    if (error.status === 401) return {status:400,code:'GARMIN_KEY_REJECTED',message:'Garmin avviste nøkkelen. Kontroller at du bruker en aktiv Personal API-nøkkel fra Garmin Connect.'};
    if (error.status === 403) return {status:502,code:'GARMIN_ACCESS_REJECTED',message:'Garmin avviste tilgangen. Nøkkelen ble ikke lagret. Prøv igjen senere.'};
    if (error.status === 429) return {status:503,code:'GARMIN_RATE_LIMITED',message:'Garmin har mottatt for mange forespørsler. Vent litt før du prøver igjen.'};
    if (error.status === 0) return {status:503,code:'GARMIN_UNREACHABLE',message:'LifeHint fikk ikke kontakt med Garmin. Nøkkelen ble ikke lagret. Prøv igjen.'};
    return {status:503,code:'GARMIN_UNAVAILABLE',message:'Garmin svarte med en feil. Nøkkelen ble ikke lagret. Prøv igjen senere.'};
  }
  return {status:503,code:'PROVIDER_UNAVAILABLE',message:'Vi fikk ikke hentet opplysninger fra datakilden. Prøv igjen, eller sjekk tilkoblingen under Meg.'};
}
