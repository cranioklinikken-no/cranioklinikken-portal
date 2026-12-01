# Cranioklinikken · Terapeutportal

Felles, innlogget plattform for terapeutene på Cranioklinikken: praktisk info og koder,
møter, dokumentlenker, oppslagstavle, terapeutliste og lenke til romkalenderen
(Maxilla og Mandibula).

## Teknikk

- **Netlify**: statisk side, ingen byggesteg (`publish = "."`).
- **Supabase** (prosjekt `tjzxtgslprmxmrvvegpu`): innlogging med e-postlenke/kode og databasen.
  Tabellene heter `cranio_*` og ligger side om side med andre apper i samme prosjekt.
- Tilgang styres av tabellen `cranio_members`. Bare aktive medlemmer kan lese noe;
  bare administratorer kan endre info, møter, lenker og medlemmer. Alle medlemmer kan skrive oppslag.

## Filer

| Fil | Innhold |
|---|---|
| `index.html` | Skall som laster appen |
| `app.js` | All logikk: innlogging, sider, skjemaer |
| `styles.css` | Utseende (bronse/gull, Cormorant Garamond + Inter) |
| `config.js` | Supabase-adresse og offentlig nøkkel, klinikkens navn |
| `netlify.toml` | Sikkerhetshoder (CSP m.m.) og noindex |

## Engangsoppsett i Supabase

Authentication → URL Configuration → **Redirect URLs**: legg til
`https://cranioklinikken-portal.netlify.app/**`. Ellers sender innloggingslenken folk til feil side.

## Legge til en terapeut

Logg inn som administrator → **Innstillinger** → «+ Ny terapeut».
