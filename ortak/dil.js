// Küp Evreni dil desteği (site menüleri). Sayfa Türkçe yazılır; seçilen dil Türkçe değilse
// ortak/dil/<kod>.json yüklenir (anahtar = Türkçe metin, {0} {1} = değişen kısımlar) ve sayfadaki
// yazılar, placeholder/title/aria-label ile alert/confirm/prompt metinleri yerinde çevrilir.
// Yeni eklenen yazılar MutationObserver ile kendiliğinden çevrilir. translate="no" olan yerlere
// (sohbet, kullanıcı adları) dokunulmaz. Seçim: localStorage.kupDil; class="dilSec" olan <select>'ler dil seçicidir.
(function () {
  const DILLER = [["tr", "Türkçe"], ["en", "English"], ["fr", "Français"], ["ru", "Русский"], ["es", "Español"]];
  const KODLAR = DILLER.map(d => d[0]);
  let kod = "tr";
  try { kod = localStorage.getItem("kupDil") || ""; } catch (e) {}
  if (!KODLAR.includes(kod)) {
    const n = (navigator.language || "tr").slice(0, 2).toLowerCase();
    kod = KODLAR.includes(n) ? n : "en";
  }
  document.documentElement.lang = kod;

  const tam = new Map();   // Türkçe → çeviri
  const kalip = [];        // { re, ceviri } ({0} içerenler)
  const ATTR = ["placeholder", "title", "aria-label"];
  const kacir = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  function yukle(sozluk) {
    onbellek.clear();
    for (const [k, v] of Object.entries(sozluk)) {
      if (!v || k === v) continue;
      const anahtar = k.replace(/\s+/g, " ").trim();
      if (/\{\d+\}/.test(anahtar)) {
        const sira = [];
        const re = new RegExp("^" + anahtar.split(/(\{\d+\})/).map(p => {
          const m = p.match(/^\{(\d+)\}$/);
          if (m) { sira.push(+m[1]); return "(.+?)"; }
          return kacir(p);
        }).join("") + "$", "s");
        kalip.push({ re, sira, ceviri: v });
      } else tam.set(anahtar, v);
    }
  }

  // Bir metnin çevirisi (bulunamazsa null). Baştaki/sondaki boşluklar korunur.
  const onbellek = new Map();   // sık çizilen yazılar (canvas) için
  function cevir(metin) {
    if (!metin || kod === "tr") return null;
    if (onbellek.has(metin)) return onbellek.get(metin);
    const c = cevir0(metin);
    if (onbellek.size > 5000) onbellek.clear();
    onbellek.set(metin, c);
    return c;
  }
  function cevir0(metin) {
    const m = metin.match(/^(\s*)([\s\S]*?)(\s*)$/);
    const ic = m[2].replace(/\s+/g, " ");
    if (!ic || !/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(ic)) return null;
    const s = icCevir(ic, 0);
    return s == null ? null : m[1] + s + m[3];
  }

  let kalipKapali = false;   // satır öğesinin tamamı çevrilirken {0} kalıpları kullanılmaz (fazla yutar)
  function icCevir(ic, derin) {
    let s = tam.get(ic);
    if (s != null) return s;
    if (!kalipKapali) for (const k of kalip) {
      const r = ic.match(k.re);
      if (!r) continue;
      return k.ceviri.replace(/\{(\d+)\}/g, (_, i) => {
        const parca = r[k.sira.indexOf(+i) + 1] ?? "";
        return tam.get(parca.trim()) ?? parca;
      });
    }
    if (derin > 5) return null;
    // Başında emoji / işaret varsa ("🐾 Oyun adı", "· henüz oynanmadı"): geri kalanını çevir
    // (önce rakamlar metinde kalır: "🪖 1. Dünya Savaşı"; olmazsa "1. Madde" gibi numara da ayrılır)
    for (const re of [/^([^A-Za-z0-9ÇĞİÖŞÜçğıöşü]+)([\s\S]+)$/, /^([^A-Za-zÇĞİÖŞÜçğıöşü]+)([\s\S]+)$/]) {
      const on = ic.match(re);
      if (on) { const r = icCevir(on[2], derin + 1); if (r != null) return on[1] + r; }
    }
    // Sonunda emoji / işaret varsa ("Hız ❌")
    const son = ic.match(/^([\s\S]*?[A-Za-zÇĞİÖŞÜçğıöşü.!?…])([^A-Za-z0-9ÇĞİÖŞÜçğıöşü.!?…]+)$/);
    if (son) { const r = icCevir(son[1], derin + 1); if (r != null) return r + son[2]; }
    // " · " ile ayrılmış parçalar ("🙂 İşsiz · Oyuncu"): çevrilebilenler çevrilir
    if (ic.includes(" · ")) {
      const p = ic.split(" · ").map(x => icCevir(x, derin + 1));
      if (p.some(x => x != null)) return ic.split(" · ").map((x, i) => p[i] ?? x).join(" · ");
    }
    // Birleştirilmiş cümleler ("Açıklama. Ek not."): her cümle ayrı çevrilir
    const cumle = ic.split(/(?<=[.!?…])\s+/);
    if (cumle.length > 1) {
      const c = cumle.map(x => icCevir(x, derin + 1));
      if (c.every(x => x != null)) return c.join(" ");
    }
    return null;
  }

  const yasak = el => el && el.closest && el.closest('script,style,textarea,[translate="no"],.notranslate');

  // İçinde kalın/italik parçalar olan satırlar ("<b>Pompala</b>: ekrana tıkla..."): parçalar tek tek
  // çevrilemez, satırın tamamı çevrilir (kalın yazı düz yazıya döner). id taşıyan (oyunun güncellediği)
  // parçalar varsa dokunulmaz.
  const SATIR_ICI = /^(B|STRONG|I|EM|U|SPAN|SMALL|KBD|CODE|MARK)$/;
  function karisik(n) {
    if (!n.firstElementChild) return false;
    for (const e of n.querySelectorAll("*"))
      if (!SATIR_ICI.test(e.tagName) || e.id || (e.tagName === "SPAN" && e.className) || e.matches('[translate="no"],.notranslate')) return false;
    return true;
  }

  // Kalın parçalar sözlükte [b]...[/b] ile yazılır (uygulamadaki zengin yazıyla aynı anahtar)
  function serile(n) {
    let s = "";
    for (let k = n.firstChild; k; k = k.nextSibling)
      s += (k.nodeType === 1 && (k.tagName === "B" || k.tagName === "STRONG")) ? "[b]" + k.textContent + "[/b]" : k.textContent;
    return s;
  }
  function yaz(n, c) {
    n.textContent = "";
    c.split(/\[b\]([\s\S]*?)\[\/b\]/).forEach((p, i) => {
      if (!p) return;
      if (i % 2) { const b = document.createElement("b"); b.textContent = p; n.appendChild(b); }
      else n.appendChild(document.createTextNode(p.replace(/\[\/?[a-z]+[^\]]*\]/g, "")));
    });
  }

  function dugum(n) {
    if (n.nodeType === 3) {
      if (yasak(n.parentElement)) return;
      const c = cevir(n.nodeValue);
      if (c != null && c !== n.nodeValue) n.nodeValue = c;
    } else if (n.nodeType === 1) {
      if (yasak(n)) return;
      for (const a of ATTR) {
        const v = n.getAttribute(a);
        if (v) { const c = cevir(v); if (c != null && c !== v) n.setAttribute(a, c); }
      }
      if (n.tagName === "INPUT" && (n.type === "button" || n.type === "submit") && n.value) {
        const c = cevir(n.value); if (c != null) n.value = c;
      }
      if (karisik(n)) {
        kalipKapali = true;
        let c = null;
        try {
          c = cevir0(n.textContent);
          if (c == null) { const isa = serile(n); if (isa !== n.textContent) c = cevir0(isa); }
        } finally { kalipKapali = false; }
        if (c != null) { yaz(n, c); return; }
      }
      for (let k = n.firstChild; k; k = k.nextSibling) dugum(k);
    }
  }

  function seciciler() {
    document.querySelectorAll("select.dilSec").forEach(s => {
      if (s.dataset.hazir) return;
      s.dataset.hazir = "1";
      s.setAttribute("translate", "no");
      const kisa = s.classList.contains("kisa");   // üst çubuk: sadece dil kodu
      s.innerHTML = DILLER.map(([k, ad]) => `<option value="${k}"${k === kod ? " selected" : ""}>🌐 ${kisa ? k.toUpperCase() : ad}</option>`).join("");
      s.onchange = () => {
        try { localStorage.setItem("kupDil", s.value); } catch (e) {}
        location.reload();   // Türkçe metinler yeniden kurulsun diye sayfa yenilenir
      };
    });
  }

  // alert / confirm / prompt metinleri de çevrilir
  for (const f of ["alert", "confirm", "prompt"]) {
    const asil = window[f].bind(window);
    window[f] = (msg, ...rest) => asil(typeof msg === "string" ? (cevir(msg) ?? msg) : msg, ...rest);
  }

  // Tuvale (canvas) çizilen yazılar: fillText / strokeText / measureText aynı çeviriyi kullanır
  if (kod !== "tr" && window.CanvasRenderingContext2D) {
    const P = CanvasRenderingContext2D.prototype;
    for (const f of ["fillText", "strokeText", "measureText"]) {
      const asil = P[f];
      P[f] = function (metin, ...rest) { return asil.call(this, typeof metin === "string" ? (cevir(metin) ?? metin) : metin, ...rest); };
    }
  }

  window.KupDil = { kod, DILLER, t: s => cevir(s) ?? s };

  function basla() {
    seciciler();
    if (kod === "tr") return;
    dugum(document.body);
    new MutationObserver(list => {
      for (const m of list) {
        if (m.type === "characterData") dugum(m.target);
        else if (m.type === "attributes") dugum(m.target);
        else m.addedNodes.forEach(dugum);
      }
      seciciler();
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTR });
  }

  const hazir = () => document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", basla) : basla();
  if (kod === "tr") { hazir(); return; }
  // Sözlük eşzamanlı yüklenir: oyunlar ilk karede tuvale yazı çizip önbelleğe alabiliyor (ör. harita
  // etiketleri); sözlük o andan önce hazır olmalı. Dosya küçük ve servis çalışanı önbelleğinde.
  try {
    const x = new XMLHttpRequest();
    x.open("GET", new URL("dil/" + kod + ".json", document.currentScript ? document.currentScript.src : location.href), false);
    x.send();
    if ((x.status === 200 || x.status === 0) && x.responseText) yukle(JSON.parse(x.responseText));
  } catch (e) {}
  hazir();
})();
