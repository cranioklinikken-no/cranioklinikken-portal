# CLAUDE.md

## Publisering til Netlify koster kreditter
Hver publisering fra produksjonsgrenen (`main`) koster 15 Netlify-kreditter, og månedskvoten er begrenset. Derfor:
- **Samle endringene.** Ikke push mellomsteg eller småjusteringer én og én til `main`. Gjør hele oppgaven ferdig og send den ut i én push.
- **Større arbeid på egen gren.** Jobb på en arbeidsgren og test på forhåndsvisningen (gratis). Slå sammen til `main` én gang når alt er godkjent.
- **`[skip netlify]` når nettsiden ikke endres.** Endringer kun i README, CLAUDE.md, dokumentasjon, tester o.l. skal ha `[skip netlify]` i commit-meldingen.
- Ikke start ny publisering manuelt i Netlify uten at Tine ber om det.
