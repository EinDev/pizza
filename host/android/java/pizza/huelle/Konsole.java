package pizza.huelle;

import android.graphics.Typeface;
import android.os.SystemClock;
import android.text.InputType;
import android.text.Layout;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.text.style.StyleSpan;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * Konsole: Mitschrift der Ausgaben und Eingabezeile. Die Texte stehen in {@code src/konsole.rs}; hier wird nur angehängt.
 */
final class Konsole implements Ansicht {
    // Arten der Stücke, wie konsole::stueck in Rust
    private static final int FEHLERAUSGABE = 2, WARNUNG = 3, FEHLER = 4, PANIK = 5, ECHO = 6, HINWEIS = 7, LEEREN = 8;
    /**
     * Ab dieser Länge beginnt ein neuer Textblock (ein einziger langer wäre bei jedem Anhängen neu zu setzen), nach dem Doppelten auch
     * mitten in einer Zeile.
     */
    private static final int BLOCK = 4000;
    /** So lange darf ein Bild mit neuer Ausgabe dauern (ms); danach richtet sich {@link #menge}. */
    private static final int BILD_MS = 40;
    private static final int HOECHSTENS_BLOECKE = 200;

    private final Huelle huelle;
    private final LinearLayout wurzel, text, zeile;
    private final ScrollView rolle;
    private final EditText feld;
    private final Runnable weiter = this::hole;
    private TextView letzter;
    /** Zeilenumbruch am Ende des letzten Blocks, erst mit dem nächsten Stück gezeigt (sonst stünde dort eine Leerzeile). */
    private boolean umbruch;
    /** So viele Zeichen je Bild (Stücke bleiben ganz): Der Umbruch kostet je Gerät verschieden viel, eine Ausgabeflut hielte die App sonst an. */
    private int menge = 1000;
    private long letztesBild;
    /** Am Ende stehen: neue Ausgabe und die Bildschirmtastatur schieben nach, bis der Nutzer hochrollt. */
    private boolean folgen = true;

    Konsole(Huelle h) {
        huelle = h;
        text = new LinearLayout(h);
        text.setOrientation(LinearLayout.VERTICAL);
        text.setPadding(dp(14), dp(10), dp(14), dp(16));
        rolle = new ScrollView(h);
        rolle.setFillViewport(true);
        rolle.setDefaultFocusHighlightEnabled(false);
        rolle.addView(text);
        rolle.setOnScrollChangeListener((v, x, y, altX, altY) -> folgen = y + rolle.getHeight() >= text.getHeight() - dp(40));
        rolle.addOnLayoutChangeListener((v, l, o, r, u, al, ao, ar, au) -> {
            if (folgen) zumEnde();
        });

        feld = new EditText(h);
        feld.setTypeface(Typeface.MONOSPACE);
        feld.setSingleLine(true);
        feld.setImeOptions(EditorInfo.IME_ACTION_SEND | EditorInfo.IME_FLAG_NO_EXTRACT_UI | EditorInfo.IME_FLAG_NO_FULLSCREEN);
        feld.setOnEditorActionListener((v, aktion, taste) -> {
            // Eine echte Eingabetaste meldet Drücken und Loslassen
            if (taste == null || taste.getAction() == android.view.KeyEvent.ACTION_DOWN) sende();
            return true;
        });
        Button senden = knopf(R.string.senden, R.string.senden, this::sende);
        Button ende = knopf(R.string.eingabe_ende, R.string.eingabe_ende_lang, () -> beantworte(null));
        zeile = new LinearLayout(h);
        zeile.setGravity(Gravity.CENTER_VERTICAL);
        zeile.setBackgroundColor(h.getColor(R.color.flaeche2));
        zeile.setPadding(dp(12), dp(4), dp(6), dp(4));
        zeile.addView(feld, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        zeile.addView(senden);
        zeile.addView(ende);
        zeile.setVisibility(View.GONE);

        wurzel = new LinearLayout(h);
        wurzel.setOrientation(LinearLayout.VERTICAL);
        wurzel.addView(rolle, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        wurzel.addView(zeile);
        verbinde();
    }

    private int dp(int n) {
        return Math.round(n * huelle.getResources().getDisplayMetrics().density);
    }

    private Button knopf(int text, int lang, Runnable was) {
        Button b = new Button(huelle, null, android.R.attr.borderlessButtonStyle);
        b.setText(text);
        b.setContentDescription(huelle.getString(lang));
        b.setTextColor(huelle.getColor(R.color.akzent));
        b.setMinWidth(0);
        b.setMinimumWidth(0);
        b.setOnClickListener(v -> was.run());
        return b;
    }

    @Override
    public View sicht() {
        return wurzel;
    }

    @Override
    public void nachricht(int art, long zahl, String text) {
        if (art == Nachricht.KONSOLE) plane();
        else if (art == Nachricht.EINGABE) eingabe((int) zahl, text);
        else if (art == Nachricht.ENDE) eingabe(-1, "");
    }

    @Override
    public void gezeigt(boolean an) {}

    @Override
    public boolean vollbild() {
        return false;
    }

    @Override
    public boolean zurueck() {
        return false;
    }

    @Override
    public void entferne() {
        wurzel.removeCallbacks(weiter);
    }

    // ------------------------------------------------------------ Ausgabe

    /** Ein Durchgang je Bild, egal wie oft das Programm schreibt. */
    private void plane() {
        wurzel.removeCallbacks(weiter);
        wurzel.postOnAnimation(weiter);
    }

    private void hole() {
        long jetzt = SystemClock.uptimeMillis();
        if (letztesBild != 0) menge = jetzt - letztesBild > BILD_MS ? Math.max(200, menge / 2) : Math.min(16000, menge * 2);
        letztesBild = jetzt;
        for (int n = 0, art; n < menge; ) {
            if ((art = holeStueck()) == 0) {
                letztesBild = 0;
                return;
            }
            String s = Kern.text();
            haenge(art, s);
            n += s.length() + 1;
            while (text.getChildCount() > HOECHSTENS_BLOECKE) text.removeViewAt(0);
        }
        plane();
    }

    private void zumEnde() {
        rolle.scrollTo(0, Math.max(0, text.getHeight() - rolle.getHeight()));
    }

    private void haenge(int art, String s) {
        if (art == LEEREN) {
            text.removeAllViews();
            letzter = null;
            umbruch = false;
            return;
        }
        // Lange Stücke an Zeilengrenzen teilen
        for (int von = 0; von < s.length(); ) {
            int bis = s.length();
            if (bis - von > BLOCK) {
                int z = s.indexOf('\n', von + BLOCK);
                if (z >= 0) bis = z + 1;
            }
            haengeTeil(art, s.substring(von, bis));
            von = bis;
        }
    }

    private void haengeTeil(int art, String s) {
        SpannableStringBuilder b = new SpannableStringBuilder();
        if (letzter == null || (umbruch && letzter.length() > BLOCK) || letzter.length() > 2 * BLOCK) {
            letzter = new TextView(huelle);
            letzter.setTypeface(Typeface.MONOSPACE);
            letzter.setTextSize(14);
            letzter.setTextColor(huelle.getColor(R.color.text));
            letzter.setTextIsSelectable(true);
            // Ausgabe wörtlich: keine Trennstriche, und der einfache Umbruch ist um ein Vielfaches schneller
            letzter.setBreakStrategy(Layout.BREAK_STRATEGY_SIMPLE);
            letzter.setHyphenationFrequency(Layout.HYPHENATION_FREQUENCY_NONE);
            letzter.setDefaultFocusHighlightEnabled(false);
            letzter.setText("", TextView.BufferType.EDITABLE);
            text.addView(letzter);
        } else if (umbruch) {
            b.append('\n');
        }
        umbruch = s.endsWith("\n");
        int von = b.length();
        b.append(s, 0, umbruch ? s.length() - 1 : s.length());
        int farbe = art == WARNUNG ? R.color.warnung
                : art == FEHLERAUSGABE || art == FEHLER || art == PANIK ? R.color.fehler
                : art == ECHO ? R.color.akzent
                : art == HINWEIS ? R.color.text2 : 0;
        if (farbe != 0) b.setSpan(new ForegroundColorSpan(huelle.getColor(farbe)), von, b.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        if (art == ECHO || art == PANIK) b.setSpan(new StyleSpan(Typeface.BOLD), von, b.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        letzter.append(b);
    }

    // ------------------------------------------------------------ Eingabe

    private void eingabe(int art, String aufforderung) {
        InputMethodManager tastatur = huelle.getSystemService(InputMethodManager.class);
        // Auswählbarer Text nimmt sonst beim Tippen mit echter Tastatur der Eingabezeile den Fokus weg
        rolle.setDescendantFocusability(art < 0 ? ViewGroup.FOCUS_BEFORE_DESCENDANTS : ViewGroup.FOCUS_BLOCK_DESCENDANTS);
        if (art < 0) {
            zeile.setVisibility(View.GONE);
            tastatur.hideSoftInputFromWindow(wurzel.getWindowToken(), 0);
            return;
        }
        // Zahl: nur andere Tastatur, kein Filter – was gültig ist, entscheidet das Programm wie überall
        feld.setRawInputType(art == 1
                ? InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_FLAG_DECIMAL | InputType.TYPE_NUMBER_FLAG_SIGNED
                : InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        feld.setHint(art == 1 ? R.string.eingabe_zahl : R.string.eingabe);
        feld.setContentDescription(aufforderung.isEmpty() ? null : aufforderung);
        zeile.setVisibility(View.VISIBLE);
        feld.requestFocus();
        feld.post(() -> {
            tastatur.showSoftInput(feld, 0);
            folgen = true;
            zumEnde();
        });
    }

    private void sende() {
        beantworte(feld.getText().toString());
    }

    private void beantworte(String s) {
        feld.setText("");
        antworte(s);
    }

    private static native void verbinde();
    /** Art des nächsten Stücks (Text mit {@link Kern#text()}), 0 = nichts mehr. */
    private static native int holeStueck();
    /** Antwort auf {@link Nachricht#EINGABE}; {@code null} = Ende der Eingabe. */
    private static native void antworte(String text);
}
