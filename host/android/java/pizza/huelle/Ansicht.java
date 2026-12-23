package pizza.huelle;

import android.view.View;

/**
 * Eine Ansicht der App (Konsole, Herd, Theke). Gehört einer Activity, nicht dem Programm: Beim Anlegen holt sie sich ihren Stand
 * aus Rust ({@code verbinde()}). Alle Aufrufe im UI-Faden.
 */
interface Ansicht {
    View sicht();

    /** Nachricht aus dem Bereich dieser Ansicht (oder {@link Nachricht#ANSICHT} an alle: siehe {@link #gezeigt}). */
    void nachricht(int art, long zahl, String text);

    /** Ist ab jetzt zu sehen bzw. nicht mehr (andere Ansicht vorn). */
    void gezeigt(boolean an);

    /** Die App ist (wieder) zu sehen und diese Ansicht vorn. */
    default void sichtbar() {}

    /** Vollbild ohne Systemleisten (Spiele)? Sonst hält die Hülle die Ränder für Leisten und Tastatur frei. */
    boolean vollbild();

    /** Zurück-Taste oder -Geste; {@code false} = die App verlassen. */
    boolean zurueck();

    /** Die Activity geht (vielleicht nur zum Neubau): Verweise lösen, das Programm läuft weiter. */
    void entferne();
    /** Die App wird verlassen: Bild und Aufbau für einen Fehlerbericht festhalten ({@link Protokoll}). */
    void festhalten();
}
