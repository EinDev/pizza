package pizza.huelle;

import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.util.Arrays;

/**
 * Bild der Handy-Steuerung über dem Spiel: Laufknüppel, Sprungknopf und am Anfang ein Hinweis; Maße und Farben wie im Playground
 * ({@code .herd-knueppel} usw. in {@code site/css/app.css}). Was sie tut, steht in {@code src/steuerung.rs}, die Finger bekommt
 * {@link Fenster}. Bewegt werden nur kleine Ansichten – das Spiel darunter muss dafür nicht neu zusammengesetzt werden.
 */
final class Steuerung extends FrameLayout {
    private static final int HILFE_MS = 6000;
    private static final int RAND = 0x73ffffff, RAND_SPRINT = 0xffffd23a, FLAECHE = 0x47000000, GEDRUECKT = 0x59ffffff;

    /** Pixeldichte, für die sie gebaut ist. */
    final float dichte = getResources().getDisplayMetrics().density;
    private final GradientDrawable ring = kreis(FLAECHE), sprungGrund = kreis(FLAECHE);
    private final View knueppel = new View(getContext()), knauf = new View(getContext());
    private final TextView sprung = new TextView(getContext()), hilfe = new TextView(getContext());
    /** Knüppel x, y, Knauf-Versatz x, y, Sprint, Sprungknopf x, y, gedrückt (logische Pixel). */
    private final float[] bild = new float[8], neu = new float[8];

    Steuerung(Huelle h, boolean mitHilfe) {
        super(h);
        knueppel.setBackground(ring);
        addView(knueppel, new LayoutParams(px(120), px(120)));
        GradientDrawable k = new GradientDrawable();
        k.setShape(GradientDrawable.OVAL);
        k.setColor(0x8cffffff);
        knauf.setBackground(k);
        addView(knauf, new LayoutParams(px(52), px(52)));
        sprung.setBackground(sprungGrund);
        sprung.setText(R.string.sprung);
        sprung.setGravity(Gravity.CENTER);
        sprung.setTextColor(Color.WHITE);
        sprung.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 13);
        sprung.setTypeface(Typeface.DEFAULT_BOLD);
        addView(sprung, new LayoutParams(px(76), px(76)));
        if (mitHilfe) {
            GradientDrawable g = new GradientDrawable();
            g.setColor(0x99000000);
            g.setCornerRadius(px(8));
            hilfe.setBackground(g);
            hilfe.setPadding(px(12), px(6), px(12), px(6));
            hilfe.setGravity(Gravity.CENTER);
            hilfe.setTextColor(Color.WHITE);
            hilfe.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            addView(hilfe, new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.CENTER_HORIZONTAL));
            hilfe.postDelayed(() -> removeView(hilfe), HILFE_MS);
            hinweis(getResources().getConfiguration());
        }
    }

    /** Abstand des Hinweises zum Ausschnitt der Kamera. */
    void rand(int links, int oben, int rechts) {
        LayoutParams p = (LayoutParams) hilfe.getLayoutParams();
        if (p == null || p.leftMargin == links + px(16) && p.topMargin == oben + px(12) && p.rightMargin == rechts + px(16)) return;
        p.setMargins(links + px(16), oben + px(12), rechts + px(16), 0);
        post(hilfe::requestLayout);
    }

    /** Übernimmt den Stand aus Rust. Nur was sich ändert, wird neu gezeichnet: Umsehen kommt mit jeder Bewegung hier vorbei. */
    void zeichne() {
        Fenster.steuerungsbild(neu);
        if (Arrays.equals(neu, bild)) return;
        System.arraycopy(neu, 0, bild, 0, bild.length);
        mitte(knueppel, bild[0], bild[1], 120);
        mitte(knauf, bild[0] + bild[2], bild[1] + bild[3], 52);
        ring.setStroke(px(2), bild[4] > 0 ? RAND_SPRINT : RAND);
        sprung.setVisibility(bild[5] < 0 ? GONE : VISIBLE);
        mitte(sprung, bild[5], bild[6], 76);
        sprungGrund.setColor(bild[7] > 0 ? GEDRUECKT : FLAECHE);
    }

    @Override
    protected void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        hinweis(c);
    }

    private void hinweis(Configuration c) {
        boolean hoch = c.orientation == Configuration.ORIENTATION_PORTRAIT;
        hilfe.setText(getContext().getString(R.string.steuerung_hilfe) + (hoch ? getContext().getString(R.string.steuerung_quer) : ""));
    }

    private void mitte(View v, float x, float y, int groesse) {
        v.setTranslationX((x - groesse / 2f) * dichte);
        v.setTranslationY((y - groesse / 2f) * dichte);
    }

    private GradientDrawable kreis(int farbe) {
        GradientDrawable k = new GradientDrawable();
        k.setShape(GradientDrawable.OVAL);
        k.setColor(farbe);
        k.setStroke(px(2), RAND);
        return k;
    }

    private int px(float dp) {
        return Math.round(dp * dichte);
    }
}
