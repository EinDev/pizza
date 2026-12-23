package pizza.huelle;

/** Nachrichtenarten Rust → Java; gleiche Zahlen in {@code src/post.rs}. Jeder Bereich hat seinen Hunderter. */
final class Nachricht {
    private Nachricht() {}

    static final int ANSICHT = 1;
    static final int SCHLIESSEN = 2;

    static final int KONSOLE = 100;
    static final int EINGABE = 101;
    static final int ENDE = 102;

    static final int TITEL = 200;
    static final int MAUSFANG = 201;
    static final int FELD = 202;

    static final int THEKE = 300;
    static final int OEFFNE = 301;

    static final int TON = 400;

    static final int ABLAGE = 500;
    static final int UEBERNAHME = 501;
}
