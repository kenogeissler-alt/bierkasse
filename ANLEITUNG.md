# Bierkasse – Einrichtung (einmalig, ca. 20 Minuten, kostenlos)

## 1. Datenbank (Supabase)
1. Auf https://supabase.com kostenlos registrieren und ein neues Projekt anlegen (Region: Frankfurt).
2. Im Projekt links **SQL Editor** öffnen, den Inhalt von `schema.sql` einfügen und **Run** klicken.
3. Danach den Inhalt von `import_daten.sql` (bekommst du separat, liegt NICHT im Repository) einfügen und **Run** klicken. Damit sind alle Mitglieder und Buchungen aus der Excel-Datei drin.
   **Wichtig:** `import_daten.sql` enthält Namen, E-Mail-Adressen und die Bankverbindung. Diese Datei NICHT auf GitHub hochladen.
4. **Project Settings → API**: „Project URL“ und den „anon public“-Schlüssel in `config.js` eintragen.

## 2. Webseite (GitHub Pages)
1. Erledigt: Repository `bierkasse` ist angelegt und enthält die App.
2. `config.js` auf GitHub öffnen, Stift-Symbol, Supabase-URL und anon-Schlüssel eintragen, „Commit changes“.
3. Im Repository **Settings → Pages**: Source „Deploy from a branch“, Branch `main`, Ordner `/ (root)`, „Save“. Nach 1–2 Minuten ist die App unter https://kenogeissler-alt.github.io/bierkasse/ erreichbar.

## 3. Login einstellen
1. In Supabase **Authentication → URL Configuration**: bei „Site URL“ die GitHub-Pages-Adresse eintragen.
2. Die App öffnen, mit deiner E-Mail anmelden (du bekommst einen Link).
3. Dich selbst zum Bierkassier machen: im SQL Editor ausführen
   `update rollen set rolle = 'admin' where email = 'DEINE-EMAIL';`
4. Weitere Kassiere (z. B. Aktiven-Kassier) melden sich einmal an, dann stellst du sie unter **Verwaltung → Rollen** auf „kassier“.

Bundesbrüder melden sich mit der E-Mail an, die in der Mitgliederliste steht, und sehen nur ihr eigenes Konto.

Hinweis: Kostenlose Supabase-Projekte pausieren nach etwa einer Woche ohne Nutzung. Dann im Supabase-Dashboard auf „Restore“ klicken.
Der kostenlose Supabase-Mailversand schafft nur wenige Login-Mails pro Stunde. Für ~100 Leute auf einmal ggf. später einen eigenen Mailversand (SMTP) einrichten.
