// Nach dem Anlegen des Supabase-Projekts hier eintragen (Project Settings -> API).
// Der "anon"-Schlüssel darf öffentlich sein, die Daten schützt die Datenbank (Row Level Security).
window.BIERKASSE_CONFIG = {
  supabaseUrl: "https://iztcnrtnudtctifsqexq.supabase.co",
  supabaseAnonKey: "sb_publishable_ntAtt7y3afc2fSuF_zezEg_uOM7-Ypx",
  verbindung: "Rhaetia",
  zinsProzent: 20,
  // Bankverbindung steht NICHT hier (die Seite ist öffentlich), sondern in Supabase, Tabelle "einstellungen".
};
