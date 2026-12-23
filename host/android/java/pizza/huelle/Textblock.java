package pizza.huelle;

import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.text.Layout;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.text.style.LeadingMarginSpan;
import android.text.style.LineBackgroundSpan;
import android.text.style.RelativeSizeSpan;
import android.text.style.StyleSpan;
import android.text.style.TabStopSpan;
import android.widget.TextView;

/** Ein Stück der Mitschrift in {@link Konsole}: auswählbarer Text, Farben wie die Konsole des Playgrounds ({@code .k-…} in app.css). */
@SuppressLint("ViewConstructor")
final class Textblock extends TextView {
    // Arten der Stücke, wie konsole::stueck in Rust
    static final int AUSGABE = 1, FEHLERAUSGABE = 2, WARNUNG = 3, FEHLER = 4, PANIK = 5, ECHO = 6, HINWEIS = 7, ANANAS = 9, LIMIT = 10, ECHO_ENDE = 11;

    /** Gesammelt, aber noch nicht gesetzt: Jedes einzelne {@code append} kostete einen Umbruch. */
    private final SpannableStringBuilder neu = new SpannableStringBuilder();
    /** Zeilenumbruch am Ende, erst mit dem nächsten Stück gezeigt (sonst stünde dort eine Leerzeile). */
    private boolean umbruch;
    private boolean tabs;
    private int zeilen;

    Textblock(Context c) {
        super(c);
        setTypeface(Typeface.MONOSPACE);
        setTextSize(14);
        setTextColor(c.getColor(R.color.text));
        setTextIsSelectable(true);
        // Ausgabe wörtlich: keine Trennstriche, und der einfache Umbruch ist um ein Vielfaches schneller
        setBreakStrategy(Layout.BREAK_STRATEGY_SIMPLE);
        setHyphenationFrequency(Layout.HYPHENATION_FREQUENCY_NONE);
        setDefaultFocusHighlightEnabled(false);
        setText("", BufferType.EDITABLE);
    }

    int laenge() {
        return length() + neu.length();
    }

    int zeilen() {
        return zeilen;
    }

    boolean amZeilenende() {
        return umbruch;
    }

    /** Merkt ein Stück vor; zu sehen ist es nach {@link #setze()}. {@code breite}: Platz für eine Zeile in Pixeln. */
    void dazu(int art, String s, int breite) {
        if (umbruch) neu.append('\n');
        // Meldungen, die eine angefangene Zeile beenden, bringen den Umbruch vorn mit
        int text = art != AUSGABE && s.length() > 1 && s.charAt(0) == '\n' ? 1 : 0;
        int von = neu.length() + text;
        umbruch = s.endsWith("\n");
        neu.append(s, 0, umbruch ? s.length() - 1 : s.length());
        for (int i = s.indexOf('\n'); i >= 0; i = s.indexOf('\n', i + 1)) zeilen++;
        int bis = neu.length();
        if (von >= bis) return;
        switch (art) {
            case FEHLERAUSGABE: streifen(von, bis, R.color.fehler, 0); break;
            case WARNUNG: case ANANAS: streifen(von, bis, R.color.warnung, R.color.warnung_weich); break;
            case FEHLER: streifen(von, bis, R.color.fehler, R.color.fehler_weich); break;
            case LIMIT: streifen(von, bis, R.color.info, R.color.info_weich); break;
            case ECHO: farbe(von, bis, R.color.akzent); stil(von, bis, Typeface.BOLD); break;
            case ECHO_ENDE: farbe(von, bis, R.color.text2); stil(von, bis, Typeface.ITALIC); break;
            case HINWEIS: farbe(von, bis, R.color.text2); break;
            case PANIK:
                farbe(von, bis, R.color.fehler);
                // Das Bild im Banner bleibt ganz: eher kleiner als umbrochen
                float lang = laengsteZeile(von, bis);
                if (lang > breite) spanne(new RelativeSizeSpan(Math.max(0.4f, 0.98f * breite / lang)), von, bis);
                break;
            default: break;
        }
        if (!tabs && s.indexOf('\t') >= 0) {
            tabs = true;
            // wie im Browser alle 8 Zeichen; gilt für alles, was hinten noch dazukommt
            float z = getPaint().measureText("0");
            for (int k = 1; k <= 16; k++) neu.setSpan(new TabStopSpan.Standard(Math.round(8 * k * z)), von, bis, Spanned.SPAN_INCLUSIVE_INCLUSIVE);
        }
    }

    void setze() {
        if (neu.length() == 0) return;
        append(neu);
        neu.clear();
        neu.clearSpans();
    }

    /** Gemessen, nicht gezählt: Rahmenzeichen kommen oft aus einer anderen Schrift und sind breiter. */
    private float laengsteZeile(int von, int bis) {
        float laengste = 0;
        for (int i = von, start = von; i <= bis; i++) {
            if (i == bis || neu.charAt(i) == '\n') {
                laengste = Math.max(laengste, getPaint().measureText(neu, start, i));
                start = i + 1;
            }
        }
        return laengste;
    }

    private void farbe(int von, int bis, int farbe) {
        spanne(new ForegroundColorSpan(getContext().getColor(farbe)), von, bis);
    }

    private void stil(int von, int bis, int stil) {
        spanne(new StyleSpan(stil), von, bis);
    }

    private void streifen(int von, int bis, int farbe, int grund) {
        farbe(von, bis, farbe);
        Context c = getContext();
        spanne(new Streifen(c.getColor(farbe), grund == 0 ? 0 : c.getColor(grund), getResources().getDisplayMetrics().density), von, bis);
    }

    private void spanne(Object was, int von, int bis) {
        neu.setSpan(was, von, bis, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
    }

    /** Farbiger Rand vor den Zeilen einer Meldung, auf Wunsch mit Grund über die ganze Breite. */
    private static final class Streifen implements LeadingMarginSpan, LineBackgroundSpan {
        private final int rand, grund;
        private final float dichte;

        Streifen(int rand, int grund, float dichte) {
            this.rand = rand;
            this.grund = grund;
            this.dichte = dichte;
        }

        @Override
        public int getLeadingMargin(boolean erste) {
            return Math.round(9 * dichte);
        }

        @Override
        public void drawLeadingMargin(Canvas c, Paint p, int x, int richtung, int oben, int linie, int unten, CharSequence t, int von, int bis, boolean erste, Layout l) {}

        @Override
        public void drawBackground(Canvas c, Paint p, int links, int rechts, int oben, int linie, int unten, CharSequence t, int von, int bis, int zeile) {
            int alt = p.getColor();
            if (grund != 0) {
                p.setColor(grund);
                c.drawRect(links, oben, rechts, unten, p);
            }
            p.setColor(rand);
            c.drawRect(links, oben, links + 2 * dichte, unten, p);
            p.setColor(alt);
        }
    }
}
