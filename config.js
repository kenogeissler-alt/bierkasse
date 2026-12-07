// Nach dem Anlegen des Supabase-Projekts hier eintragen (Project Settings -> API).
// Der "anon"-Schlüssel darf öffentlich sein, die Daten schützt die Datenbank (Row Level Security).
window.BIERKASSE_CONFIG = {
  supabaseUrl: "https://DEIN-PROJEKT.supabase.co",
  supabaseAnonKey: "DEIN-ANON-KEY",
  verbindung: "Rhaetia",
  zinsProzent: 20,
  // Bankverbindung steht NICHT hier (die Seite ist öffentlich), sondern in Supabase, Tabelle "einstellungen".
};
