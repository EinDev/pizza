  // ───────────── Sortieren (K-022) ─────────────
  // Eigener TimSort statt Array.prototype.sort: Die Folge der Vergleiche ist im Programm sichtbar (Schritte, Ausgaben im
  // Vergleicher), hängt bei Array.prototype.sort aber von der Engine ab – neuere V8 (Node 26, aktuelles Chrome) vergleichen
  // anders als ältere. Gegenstück zu laufzeit/src/sort.rs (beide nach V8s früherem array-sort.tq): Änderungen immer in beiden.
  const MIN_GALOPP = 7;

  /** Sortiert das Array a stabil an Ort und Stelle; vergleich(x, y) liefert eine Zahl (NaN zählt als 0). */
  function sortiereStabil(a, vergleich) {
    const n = a.length;
    if (n < 2) return a;
    const c = (x, y) => { const v = vergleich(x, y); return v !== v ? 0 : v; };
    const basen = [], laengen = [];
    let minGalopp = MIN_GALOPP;

    function zaehleLauf(von, bis) {
      if (von + 1 === bis) return 1;
      let vorher = a[von + 1], laenge = 2;
      const fallend = c(vorher, a[von]) < 0;
      for (let i = von + 2; i < bis; i++) {
        const x = a[i];
        if ((c(x, vorher) < 0) !== fallend) break;
        vorher = x;
        laenge++;
      }
      if (fallend) for (let l = von, r = von + laenge - 1; l < r; l++, r--) { const t = a[l]; a[l] = a[r]; a[r] = t; }
      return laenge;
    }

    function binaerEinfuegen(von, start, bis) {
      if (start === von) start++;
      for (; start < bis; start++) {
        const x = a[start];
        let l = von, r = start;
        while (l < r) {
          const m = l + ((r - l) >> 1);
          if (c(x, a[m]) < 0) r = m; else l = m + 1;
        }
        for (let p = start; p > l; p--) a[p] = a[p - 1];
        a[l] = x;
      }
    }

    // Einfügestelle von x in arr[basis … basis+laenge): links = vor gleichen, sonst hinter gleichen Werten
    function galopp(links, arr, x, basis, laenge, tipp) {
      const davor = links ? (i) => c(arr[basis + i], x) < 0 : (i) => !(c(x, arr[basis + i]) < 0);   // liegt arr[i] vor der Stelle?
      let letzter = 0, versatz = 1;
      if (davor(tipp)) {
        const max = laenge - tipp;
        while (versatz < max && davor(tipp + versatz)) { letzter = versatz; versatz = versatz * 2 + 1; }
        if (versatz > max) versatz = max;
        letzter += tipp;
        versatz += tipp;
      } else {
        const max = tipp + 1;
        while (versatz < max && !davor(tipp - versatz)) { letzter = versatz; versatz = versatz * 2 + 1; }
        if (versatz > max) versatz = max;
        const t = letzter;
        letzter = tipp - versatz;
        versatz = tipp - t;
      }
      letzter++;
      while (letzter < versatz) {
        const m = letzter + ((versatz - letzter) >> 1);
        if (davor(m)) letzter = m + 1; else versatz = m;
      }
      return versatz;
    }
    const galoppLinks = (arr, x, basis, laenge, tipp) => galopp(true, arr, x, basis, laenge, tipp);
    const galoppRechts = (arr, x, basis, laenge, tipp) => galopp(false, arr, x, basis, laenge, tipp);

    function mischeVorn(basisA, laengeA, basisB, laengeB) {
      const temp = a.slice(basisA, basisA + laengeA);
      let ziel = basisA, t = 0, b = basisB;
      const fertig = () => { for (let i = 0; i < laengeA; i++) a[ziel + i] = temp[t + i]; };
      const restB = () => { for (let i = 0; i < laengeB; i++) a[ziel + i] = a[b + i]; a[ziel + laengeB] = temp[t]; };
      a[ziel++] = a[b++];
      if (--laengeB === 0) return fertig();
      if (laengeA === 1) return restB();
      let min = minGalopp;
      for (;;) {
        let siegeA = 0, siegeB = 0;
        for (;;) {
          if (c(a[b], temp[t]) < 0) {
            a[ziel++] = a[b++];
            siegeB++; siegeA = 0;
            if (--laengeB === 0) return fertig();
            if (siegeB >= min) break;
          } else {
            a[ziel++] = temp[t++];
            siegeA++; siegeB = 0;
            if (--laengeA === 1) return restB();
            if (siegeA >= min) break;
          }
        }
        min++;
        for (let erster = true; erster || siegeA >= MIN_GALOPP || siegeB >= MIN_GALOPP; erster = false) {
          min = Math.max(1, min - 1);
          minGalopp = min;
          siegeA = galoppRechts(temp, a[b], t, laengeA, 0);
          if (siegeA > 0) {
            for (let i = 0; i < siegeA; i++) a[ziel + i] = temp[t + i];
            ziel += siegeA; t += siegeA; laengeA -= siegeA;
            if (laengeA === 1) return restB();
            if (laengeA === 0) return fertig();
          }
          a[ziel++] = a[b++];
          if (--laengeB === 0) return fertig();
          siegeB = galoppLinks(a, temp[t], b, laengeB, 0);
          if (siegeB > 0) {
            for (let i = 0; i < siegeB; i++) a[ziel + i] = a[b + i];
            ziel += siegeB; b += siegeB; laengeB -= siegeB;
            if (laengeB === 0) return fertig();
          }
          a[ziel++] = temp[t++];
          if (--laengeA === 1) return restB();
        }
        minGalopp = ++min;
      }
    }

    function mischeHinten(basisA, laengeA, basisB, laengeB) {
      const temp = a.slice(basisB, basisB + laengeB);
      let ziel = basisB + laengeB - 1, t = laengeB - 1, p = basisA + laengeA - 1;
      const fertig = () => { for (let i = 0; i < laengeB; i++) a[ziel - (laengeB - 1) + i] = temp[i]; };
      const restA = () => {
        ziel -= laengeA; p -= laengeA;
        for (let i = laengeA - 1; i >= 0; i--) a[ziel + 1 + i] = a[p + 1 + i];
        a[ziel] = temp[t];
      };
      a[ziel--] = a[p--];
      if (--laengeA === 0) return fertig();
      if (laengeB === 1) return restA();
      let min = minGalopp;
      for (;;) {
        let siegeA = 0, siegeB = 0;
        for (;;) {
          if (c(temp[t], a[p]) < 0) {
            a[ziel--] = a[p--];
            siegeA++; siegeB = 0;
            if (--laengeA === 0) return fertig();
            if (siegeA >= min) break;
          } else {
            a[ziel--] = temp[t--];
            siegeB++; siegeA = 0;
            if (--laengeB === 1) return restA();
            if (siegeB >= min) break;
          }
        }
        min++;
        for (let erster = true; erster || siegeA >= MIN_GALOPP || siegeB >= MIN_GALOPP; erster = false) {
          min = Math.max(1, min - 1);
          minGalopp = min;
          siegeA = laengeA - galoppRechts(a, temp[t], basisA, laengeA, laengeA - 1);
          if (siegeA > 0) {
            ziel -= siegeA; p -= siegeA;
            for (let i = siegeA - 1; i >= 0; i--) a[ziel + 1 + i] = a[p + 1 + i];
            laengeA -= siegeA;
            if (laengeA === 0) return fertig();
          }
          a[ziel--] = temp[t--];
          if (--laengeB === 1) return restA();
          siegeB = laengeB - galoppLinks(temp, a[p], 0, laengeB, laengeB - 1);
          if (siegeB > 0) {
            ziel -= siegeB; t -= siegeB;
            for (let i = 0; i < siegeB; i++) a[ziel + 1 + i] = temp[t + 1 + i];
            laengeB -= siegeB;
            if (laengeB === 1) return restA();
            if (laengeB === 0) return fertig();
          }
          a[ziel--] = a[p--];
          if (--laengeA === 0) return fertig();
        }
        minGalopp = ++min;
      }
    }

    function mischeBei(i) {
      let basisA = basen[i], laengeA = laengen[i];
      const basisB = basen[i + 1];
      let laengeB = laengen[i + 1];
      laengen[i] = laengeA + laengeB;
      basen.splice(i + 1, 1);
      laengen.splice(i + 1, 1);
      const k = galoppRechts(a, a[basisB], basisA, laengeA, 0);
      basisA += k;
      laengeA -= k;
      if (laengeA === 0) return;
      laengeB = galoppLinks(a, a[basisA + laengeA - 1], basisB, laengeB, laengeB - 1);
      if (laengeB === 0) return;
      if (laengeA <= laengeB) mischeVorn(basisA, laengeA, basisB, laengeB); else mischeHinten(basisA, laengeA, basisB, laengeB);
    }

    const geordnet = (i) => i < 2 || laengen[i - 2] > laengen[i - 1] + laengen[i];
    let minLauf = n, rest = 0;
    while (minLauf >= 64) { rest |= minLauf & 1; minLauf >>= 1; }
    minLauf += rest;
    for (let von = 0; von < n;) {
      let laenge = zaehleLauf(von, n);
      if (laenge < minLauf) {
        const soll = Math.min(minLauf, n - von);
        binaerEinfuegen(von, von + laenge, von + soll);
        laenge = soll;
      }
      basen.push(von);
      laengen.push(laenge);
      while (laengen.length > 1) {
        let i = laengen.length - 2;
        if (!geordnet(i + 1) || !geordnet(i)) { if (laengen[i - 1] < laengen[i + 1]) i--; } else if (laengen[i] > laengen[i + 1]) break;
        mischeBei(i);
      }
      von += laenge;
    }
    while (laengen.length > 1) {
      let i = laengen.length - 2;
      if (i > 0 && laengen[i - 1] < laengen[i + 1]) i--;
      mischeBei(i);
    }
    return a;
  }

