import { importRouteFor } from '../links';

test.each([
  ['file:///private/var/mobile/Containers/Data/Application/X/Documents/Inbox/Viaggio%20Oman.scontrini',
    '/import?uri=file%3A%2F%2F%2Fprivate%2Fvar%2Fmobile%2FContainers%2FData%2FApplication%2FX%2FDocuments%2FInbox%2FViaggio%2520Oman.scontrini'],
  ['content://com.whatsapp.provider.media/item/123', '/import?uri=content%3A%2F%2Fcom.whatsapp.provider.media%2Fitem%2F123'],
  ['FILE:///tmp/x.SCONTRINI', '/import?uri=FILE%3A%2F%2F%2Ftmp%2Fx.SCONTRINI'],
])('file di progetto %s -> schermata importazione', (path, expected) => {
  expect(importRouteFor(path)).toBe(expected);
});

test.each([['/project/abc'], ['scontrini://project/abc'], ['file:///tmp/foto.jpg'], ['https://example.com/x.scontrini']])(
  'percorso %s non è un import',
  (path) => {
    expect(importRouteFor(path)).toBeNull();
  },
);
