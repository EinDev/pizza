package pizza.huelle;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.os.Process;

/**
 * „Nochmal“ und Öffnen gleich nach dem Verlassen: Ein Prozess ist ein Lauf (host/android/README.md), ein neuer Lauf braucht also einen
 * neuen Prozess. Diese Activity ohne eigene Anzeige läuft in ihrem eigenen ({@code :neustart}), beendet den alten und öffnet die App von vorn.
 */
public final class Neustart extends Activity {
    private static final String ALT = "alt";

    static void starte(Huelle h) {
        h.startActivity(new Intent(h, Neustart.class).putExtra(ALT, Process.myPid()));
    }

    @Override
    protected void onCreate(Bundle stand) {
        super.onCreate(stand);
        int alt = getIntent().getIntExtra(ALT, 0);
        // Wer diese Activity wiederherstellt (Übersicht der letzten Apps), will nur die App sehen
        if (stand == null && alt > 0) Process.killProcess(alt);
        startActivity(new Intent(this, Huelle.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK));
        finish();
        Process.killProcess(Process.myPid());
    }
}
