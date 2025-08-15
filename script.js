
const utleggContainer = document.getElementById('utleggContainer');
const leggTilUtleggBtn = document.getElementById('leggTilUtleggBtn');
const totalSumEl = document.getElementById('totalSum');
const lastNedPdfBtn = document.getElementById('lastNedPdfBtn');

/* ---------- FØDSELSDATO – auto hopp ---------- */
const dd = document.getElementById('dob-dag');
const mm = document.getElementById('dob-maned');
const yyyy = document.getElementById('dob-ar');
[dd, mm].forEach((el, idx) => el.addEventListener('input', () => {
  const maxLen = el.getAttribute('maxlength')|0;
  if (el.value.length >= maxLen) (idx===0? mm: yyyy).focus();
}));
function getDobISO() {
  const d = dd.value.padStart(2,'0');
  const m = mm.value.padStart(2,'0');
  const y = yyyy.value;
  return y && m && d ? `${y}-${m}-${d}` : '';
}

function updateTotal() {
  let sum = 0;
  utleggContainer.querySelectorAll('.utleggItem input[name="belop"]').forEach(inp => {
    sum += parseFloat(inp.value) || 0;
  });
  totalSumEl.textContent = sum.toFixed(2);
}

/* Marker felt som manuelt endret (hindrer at OCR overskriver uten bekreftelse) */
function markManual(el) {
  el.dataset.manual = '1';
  el.classList.remove('ocr-hit');
  el.classList.add('ocr-manual');
}
function markOCR(el) {
  el.dataset.manual = el.dataset.manual === '1' ? '1' : '0';
  el.classList.remove('ocr-manual');
  el.classList.add('ocr-hit');
}
function clearMarks(el) {
  el.classList.remove('ocr-hit','ocr-manual');
}

/* ---------- BILDEFORBEHANDLING FOR OCR ---------- */
function preprocessDataURL(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxW = 1800;
      const scale = img.width > maxW ? (maxW / img.width) : 1;
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);

      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const cx = c.getContext('2d');
      cx.drawImage(img, 0, 0, w, h);

      const imgData = cx.getImageData(0, 0, w, h);
      const d = imgData.data;
      let sum = 0;
      for (let i=0;i<d.length;i+=4) {
        const gray = 0.299*d[i] + 0.587*d[i+1] + 0.114*d[i+2];
        d[i]=d[i+1]=d[i+2]=gray; sum += gray;
      }
      const avg = sum / (d.length/4);
      const T = Math.max(100, Math.min(200, avg - 10));
      for (let i=0;i<d.length;i+=4) {
        const v = d[i] > T ? 255 : 0;
        d[i]=d[i+1]=d[i+2]=v;
      }
      cx.putImageData(imgData, 0, 0);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/* ---------- UI ELEMENTER ---------- */
function makeUtleggItem() {
  const wrap = document.createElement('div');
  wrap.className = 'utleggItem';
  wrap.innerHTML = `
    <div class="row cols-3">
      <div>
        <label>Formål</label>
        <input type="text" name="formal" required placeholder="F.eks. bussbilletter"/>
      </div>
      <div>
        <label>Beløp (kr)</label>
        <input type="number" name="belop" min="0" step="0.01" required placeholder="0,00"/>
      </div>
      <div>
        <label>Dato for utlegg</label>
        <input type="date" name="datoUtlegg" value="2025-08-15" required/>
      </div>
    </div>
    <div class="row cols-2">
      <div>
        <input type="file" class="hiddenFileInput" name="bilde" accept="image/*"/>
        <input type="hidden" name="bildeDataUrl"/>
        <div class="actions">
          <button type="button" class="chooseLibraryBtn">Velg fra bilder</button>
          <button type="button" class="openCameraBtn">📷 Ta bilde</button>
          <button type="button" class="ocrBtn">🔍 Skann kvittering</button>
        </div>
        <img class="preview" alt="Forhåndsvisning" style="display:none"/>
        <p class="ocr-note"></p>
      </div>
      <div class="actions">
        <button type="button" class="removeBtn">🗑️ Slett dette utlegget</button>
      </div>
    </div>
  `;
  const belopEl = wrap.querySelector('input[name="belop"]');
  const datoEl  = wrap.querySelector('input[name="datoUtlegg"]');
  belopEl.addEventListener('input', () => { updateTotal(); markManual(belopEl); });
  datoEl .addEventListener('input', () => markManual(datoEl));
  wrap.querySelector('.removeBtn').addEventListener('click', () => { wrap.remove(); updateTotal(); });

  const fileInput = wrap.querySelector('input[name="bilde"]');
  wrap.querySelector('.chooseLibraryBtn').addEventListener('click', () => fileInput.click());

  const preview = wrap.querySelector('.preview');
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files[0];
    if (!f) { preview.style.display='none'; preview.src=''; return; }
    const reader = new FileReader();
    reader.onload = () => { 
      preview.src = reader.result; 
      preview.style.display='block'; 
      wrap.querySelector('input[name="bildeDataUrl"]').value=''; 
    };
    reader.readAsDataURL(f);
  });

  wrap.querySelector('.openCameraBtn').addEventListener('click', () => openCameraForItem(wrap));
  wrap.querySelector('.ocrBtn').addEventListener('click', () => runOCRForItem(wrap));

  return wrap;
}

function ensureAtLeastOneItem() {
  if (!utleggContainer.querySelector('.utleggItem')) {
    utleggContainer.appendChild(makeUtleggItem());
  }
}

leggTilUtleggBtn.addEventListener('click', () => { utleggContainer.appendChild(makeUtleggItem()); });
ensureAtLeastOneItem();
updateTotal();

/* ---------- KAMERA (getUserMedia) ---------- */
const cameraModal = document.getElementById('cameraModal');
const videoEl = document.getElementById('cameraVideo');
const canvasEl = document.getElementById('cameraCanvas');
const snapBtn = document.getElementById('snapBtn');
const closeCameraBtn = document.getElementById('closeCameraBtn');
let mediaStream = null;
let currentItem = null;

async function openCameraForItem(item) {
  currentItem = item;
  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    videoEl.srcObject = mediaStream;
    cameraModal.classList.add('show');
    cameraModal.setAttribute('aria-hidden','false');
  } catch (err) {
    alert('Kunne ikke åpne kamera. Sjekk tillatelser eller prøv i en annen nettleser.');
  }
}

function closeCamera() {
  if (mediaStream) {
    mediaStream.getTracks().forEach(t => t.stop());
    mediaStream = null;
  }
  videoEl.srcObject = null;
  cameraModal.classList.remove('show');
  cameraModal.setAttribute('aria-hidden','true');
}

closeCameraBtn.addEventListener('click', closeCamera);

snapBtn.addEventListener('click', () => {
  if (!mediaStream || !currentItem) return;
  const w = videoEl.videoWidth || 1600;
  const h = videoEl.videoHeight || 1200;
  canvasEl.width = w;
  canvasEl.height = h;
  const cctx = canvasEl.getContext('2d');
  cctx.drawImage(videoEl, 0, 0, w, h);
  const dataUrl = canvasEl.toDataURL('image/jpeg', 0.9);
  const preview = currentItem.querySelector('.preview');
  preview.src = dataUrl;
  preview.style.display = 'block';
  currentItem.querySelector('input[name="bildeDataUrl"]').value = dataUrl;
  const fi = currentItem.querySelector('input[name="bilde"]');
  if (fi) fi.value = '';
  closeCamera();
});

/* ---------- OCR (Tesseract.js) med bedre parsing ---------- */
const MONTHS_NO = {
  'jan':'01','januar':'01',
  'feb':'02','februar':'02',
  'mar':'03','mars':'03',
  'apr':'04','april':'04',
  'mai':'05',
  'jun':'06','juni':'06',
  'jul':'07','juli':'07',
  'aug':'08','august':'08',
  'sep':'09','sept':'09','september':'09',
  'okt':'10','oktober':'10',
  'nov':'11','november':'11',
  'des':'12','desember':'12'
};

function normalizeAmount(str) {
  if (!str) return null;
  let s = str.replace(/\s/g,'');
  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/\./g,'').replace(',', '.');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  s = s.replace(/[^0-9.\-]/g,'');
  const n = parseFloat(s);
  return isFinite(n) ? n : null;
}

function extractAllCandidates(text) {
  const candidates = [];
  const reAll = /(?:NOK|KR|KR\.|KR:|K R|SUM|TOTAL|BEL[ØO]P)?[\s:]*([0-9]{1,3}(?:[\.,\s][0-9]{3})*(?:[\.,][0-9]{2})|[0-9]+[\.,][0-9]{2})/gim;
  let m;
  while ((m = reAll.exec(text)) !== null) {
    const val = normalizeAmount(m[1] || m[0]);
    if (val !== null) candidates.push(val);
  }
  return candidates;
}

function pickBestAmount(text) {
  const lines = text.split(/\r?\n/);
  let best = null;
  for (const line of lines) {
    if (/(TOTAL|SUM|BEL[ØO]P|KR)/i.test(line)) {
      const cands = extractAllCandidates(line);
      if (cands.length) {
        const max = Math.max(...cands);
        if (best === null || max > best) best = max;
      }
    }
  }
  if (best === null) {
    const all = extractAllCandidates(text);
    if (all.length) best = Math.max(...all);
  }
  return best;
}

function pickBestDate(text) {
  const rx1 = /(\d{1,2})[\.\/-](\d{1,2})[\.\/-](\d{2,4})/;
  const m1 = text.match(rx1);
  if (m1) {
    let [_, d, mo, y] = m1;
    d = d.padStart(2,'0'); mo = mo.padStart(2,'0');
    if (y.length === 2) y = '20' + y;
    return `${y}-${mo}-${d}`;
  }
  const rx2 = /(\d{4})[\.\/-](\d{1,2})[\.\/-](\d{1,2})/;
  const m2 = text.match(rx2);
  if (m2) {
    const y = m2[1], mo = m2[2].padStart(2,'0'), d = m2[3].padStart(2,'0');
    return `${y}-${mo}-${d}`;
  }
  const rx3 = new RegExp(`(\\d{1,2})[\\.\\s]+(${Object.keys(MONTHS_NO).join('|')})[\\s,]+(\\d{4})`, 'i');
  const m3 = text.match(rx3);
  if (m3) {
    const d = m3[1].padStart(2,'0');
    const mo = MONTHS_NO[m3[2].toLowerCase()] || '01';
    const y = m3[3];
    return `${y}-${mo}-${d}`;
  }
  return null;
}

async function ocrRecognize(dataUrl, noteEl) {
  const processed = await preprocessDataURL(dataUrl);
  let text = '';
  try {
    let r1 = await Tesseract.recognize(processed, 'nor+eng', { tessedit_pageseg_mode: 6 });
    text = r1.data.text || '';
    if (!text || text.trim().length < 10) {
      let r2 = await Tesseract.recognize(dataUrl, 'nor+eng', { tessedit_pageseg_mode: 6 });
      text = r2.data.text || '';
    }
    if (!text || text.trim().length < 10) {
      let r3 = await Tesseract.recognize(processed, 'eng', { tessedit_pageseg_mode: 6 });
      text = r3.data.text || '';
    }
  } catch (e) {
    try {
      let r4 = await Tesseract.recognize(dataUrl, 'eng', { tessedit_pageseg_mode: 6 });
      text = (r4.data && r4.data.text) ? r4.data.text : '';
    } catch (_) {}
  }
  if (!text) noteEl.textContent = 'Kunne ikke lese noe tekst fra kvitteringen.';
  return text;
}

async function runOCRForItem(item) {
  const note = item.querySelector('.ocr-note');
  note.textContent = 'Skanner kvittering…';

  let dataUrl = item.querySelector('input[name="bildeDataUrl"]').value;
  const file = item.querySelector('input[name="bilde"]').files[0];
  if (!dataUrl && file) {
    dataUrl = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = rej;
      r.readAsDataURL(file);
    });
  }
  if (!dataUrl) { note.textContent = 'Ingen kvittering valgt. Ta bilde eller velg fra bilder først.'; return; }

  try {
    const text = await ocrRecognize(dataUrl, note);
    if (!text) return;

    const foundDate = pickBestDate(text);
    const foundAmount = pickBestAmount(text);

    const belopEl = item.querySelector('input[name="belop"]');
    const datoEl  = item.querySelector('input[name="datoUtlegg"]');
    if (foundAmount !== null && belopEl.dataset.manual !== '1') { belopEl.value = foundAmount.toFixed(2); updateTotal(); markOCR(belopEl); }
    if (foundDate && datoEl.dataset.manual !== '1') { datoEl.value = foundDate; markOCR(datoEl); }

    if (!foundDate && foundAmount===null) note.textContent = 'Skanning ferdig, men fant ikke dato eller total.';
    else note.textContent = 'Skanning ferdig.' + (foundDate? ' Dato: '+foundDate: '') + (foundAmount!==null? ' Beløp: '+foundAmount.toFixed(2): '');
  } catch (err) {
    console.error(err);
    note.textContent = 'Skanning feilet. Prøv et tydeligere foto.';
  }
}

/* ---------- PDF ---------- */
function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve(null);
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}
function addScaledImageToPDF(doc, dataUrl, x, y, maxW, maxH) {
  return new Promise((resolve, reject) => {
    if (!dataUrl) return resolve(null);
    const img = new Image();
    img.onload = () => {
      const w = img.width, h = img.height;
      const scale = Math.min(maxW / w, maxH / h);
      const drawW = Math.max(1, w * scale);
      const drawH = Math.max(1, h * scale);
      try { doc.addImage(dataUrl, 'JPEG', x, y, drawW, drawH); resolve({ w: drawW, h: drawH }); }
      catch (err) { reject(err); }
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}

async function generatePDF() {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();

  try {
    const resp = await fetch('nidaros-logo.png');
    if (resp.ok) {
      const blob = await resp.blob();
      const reader = new FileReader();
      const logoData = await new Promise((res, rej) => { reader.onload = () => res(reader.result); reader.onerror = rej; reader.readAsDataURL(blob); });
      doc.addImage(logoData, 'PNG', 10, 10, 40, 40);
    }
  } catch {};

  let y = 20;
  doc.setFontSize(18);
  doc.text('Utleggsskjema - Nidaros Hockey', 60, y); y += 10;
  doc.setFontSize(14);
  doc.text('Emne: ' + (document.getElementById('emne').value || ''), 60, y); y += 20;
  doc.setFontSize(12);
  const fields = [
    ['Navn', document.getElementById('navn').value],
    ['Fødselsdato', getDobISO()],
    ['Adresse', document.getElementById('adresse').value],
    ['Telefon', document.getElementById('telefon').value],
    ['Kontonummer', document.getElementById('kontonummer').value],
  ];
  fields.forEach(([label, val]) => { doc.text(`${label}: ${val}`, 10, y); y += 7; });

  updateTotal();
  doc.text(`Total: ${totalSumEl.textContent} kr`, 10, y); y += 10;

  const items = [...utleggContainer.querySelectorAll('.utleggItem')];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const formal = item.querySelector('input[name="formal"]').value;
    const belop = item.querySelector('input[name="belop"]').value;
    const dato = item.querySelector('input[name="datoUtlegg"]').value;
    const file = item.querySelector('input[name="bilde"]').files[0];
    const camDataUrl = item.querySelector('input[name="bildeDataUrl"]').value;

    doc.addPage();
    let uy = 20;
    doc.setFontSize(14); doc.text(`Utlegg ${i + 1}`, 10, uy); uy += 10;
    doc.setFontSize(12);
    doc.text(`Formål: ${formal}`, 10, uy); uy += 7;
    doc.text(`Beløp: ${belop} kr`, 10, uy); uy += 7;
    doc.text(`Dato: ${dato}`, 10, uy); uy += 10;

    let dataUrl = camDataUrl || null;
    if (!dataUrl && file) dataUrl = await readFileAsDataURL(file);
    if (dataUrl) await addScaledImageToPDF(doc, dataUrl, 10, uy, 180, 160);
  }

  doc.addPage();
  doc.setFontSize(16);
  doc.text('Signatur', 10, 20);
  const signData = document.getElementById('signatureCanvas').toDataURL('image/png');
  try { doc.addImage(signData, 'PNG', 10, 30, 100, 40); } catch {};

  doc.setFontSize(11);
  doc.text('Dokumentet må sendes til leder@nidaroshockey.no', 10, 290);

  const emne = (document.getElementById('emne').value || 'utlegg').replace(/[^a-zA-Z0-9_\-]+/g,'_');
  doc.save(`${emne}.pdf`);
}

lastNedPdfBtn.addEventListener('click', async () => {
  const requiredIds = ['navn','adresse','telefon','kontonummer','emne'];
  for (const id of requiredIds) {
    const el = document.getElementById(id);
    if (!el.value) { el.focus(); alert('Vennligst fyll ut alle feltene før du lager PDF.'); return; }
  }
  if (!dd.value || !mm.value || !yyyy.value) { alert('Fyll inn fødselsdato (DD.MM.YYYY).'); return; }
  if (!utleggContainer.querySelector('.utleggItem')) { alert('Legg til minst ett utlegg.'); return; }
  await generatePDF();
});
