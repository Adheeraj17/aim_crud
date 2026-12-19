const form = document.getElementById("crudStudentForm");
const formHeading = document.getElementById("formHeading");
const submitBtn = document.getElementById("submitBtn");
const resetBtn = document.getElementById("resetBtn");
const editModeBanner = document.getElementById("editModeBanner");
const editModeIdLabel = document.getElementById("editModeIdLabel");
const cancelEditBtn = document.getElementById("cancelEditBtn");
const generateIdBtn = document.getElementById("generateIdBtn");

const lookupQuery = document.getElementById("lookupQuery");
const studentLookupList = document.getElementById("studentLookupList");
const lookupLoadBtn = document.getElementById("lookupLoadBtn");
const lookupDeleteBtn = document.getElementById("lookupDeleteBtn");
const lookupMatches = document.getElementById("lookupMatches");
const formDeleteByIdBtn = document.getElementById("formDeleteByIdBtn");

const fieldId = document.getElementById("fieldId");
const fieldName = document.getElementById("fieldName");
const fieldAddress = document.getElementById("fieldAddress");
const fieldPhone = document.getElementById("fieldPhone");
const fieldGmail = document.getElementById("fieldGmail");
const fieldDob = document.getElementById("fieldDob");
const fieldCourse = document.getElementById("fieldCourse");
const fieldFees = document.getElementById("fieldFees");
const fieldPaid = document.getElementById("fieldPaid");
const fieldDue = document.getElementById("fieldDue");

const formError = document.getElementById("formError");
const formReceipt = document.getElementById("formReceipt");
const receiptHeadline = document.getElementById("receiptHeadline");
const receiptIdBadge = document.getElementById("receiptIdBadge");
const receiptSummary = document.getElementById("receiptSummary");
const receiptMsgPreview = document.getElementById("receiptMsgPreview");
const receiptWhatsappBtn = document.getElementById("receiptWhatsappBtn");
const receiptSmsBtn = document.getElementById("receiptSmsBtn");
const receiptGmailBtn = document.getElementById("receiptGmailBtn");
const receiptCopyMsgBtn = document.getElementById("receiptCopyMsgBtn");

const kpiTotalStudents = document.getElementById("kpiTotalStudents");
const kpiTotalFees = document.getElementById("kpiTotalFees");
const kpiTotalPaid = document.getElementById("kpiTotalPaid");
const kpiTotalDue = document.getElementById("kpiTotalDue");

const dbStatusBadge = document.getElementById("dbStatusBadge");
const dbStatusText = document.getElementById("dbStatusText");

const recordsCount = document.getElementById("recordsCount");
const dueFilter = document.getElementById("dueFilter");
const recordsSearch = document.getElementById("recordsSearch");
const recordsTableBody = document.getElementById("recordsTableBody");
const exportCsvBtn = document.getElementById("exportCsvBtn");

const menuToggle = document.getElementById("menuToggle");
const navMenu = document.getElementById("navMenu");
const toastEl = document.getElementById("toast");

let recordsCache = [];
let editingOriginalId = null;
let latestReceiptMessage = "";

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.remove("hidden");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    toastEl.classList.add("hidden");
  }, 3000);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function setDbStatus(ok, text) {
  dbStatusBadge.classList.remove("db-checking", "db-online", "db-offline");
  dbStatusBadge.classList.add(ok ? "db-online" : "db-offline");
  dbStatusText.textContent = text;
}

function generateNextId() {
  let maxNum = 100;
  for (const rec of recordsCache) {
    const match = String(rec.id).match(/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (n > maxNum) maxNum = n;
    }
  }
  return `AIM-${maxNum + 1}`;
}

function formatMoney(num) {
  const value = Number(num) || 0;
  const display = Number.isInteger(value) ? String(value) : value.toFixed(2);
  return `${display}/-`;
}

function normalizePhones(rawPhone) {
  const rawTrimmed = String(rawPhone).trim();
  const digits = rawTrimmed.replace(/\D/g, "");
  const localTen = digits.length === 11 && digits.startsWith("0") ? digits.slice(1) : digits;
  const whatsappDigits = localTen.length === 10 ? `91${localTen}` : localTen;
  const smsNumber = rawTrimmed.startsWith("+")
    ? `+${digits}`
    : localTen.length === 10
      ? localTen
      : digits;
  return { digits, whatsappDigits, smsNumber };
}

function isAppleDevice() {
  return /iPad|iPhone|iPod|Macintosh/i.test(navigator.userAgent) && !window.MSStream;
}

async function copyTextQuietly(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function buildDataMessage(entry) {
  return [
    "*AIM COMPUTERS*",
    `ID: ${entry.id}`,
    `Name: ${entry.name}`,
    `Course: ${entry.course}`,
    `Fee: ${formatMoney(entry.fees)}`,
    `Paid: ${formatMoney(entry.paid)}`,
    `Due: ${formatMoney(entry.due)}`
  ].join("\n");
}

function buildWhatsappUrl(entry) {
  const { whatsappDigits } = normalizePhones(entry.phone);
  return `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(buildDataMessage(entry))}`;
}

function buildSmsUrl(entry) {
  const { smsNumber } = normalizePhones(entry.phone);
  const separator = isAppleDevice() ? ";?&" : "?";
  return `sms:${smsNumber}${separator}body=${encodeURIComponent(buildDataMessage(entry))}`;
}

function buildGmailUrl(entry) {
  const subject = encodeURIComponent(`AIM COMPUTERS Student Details - ${entry.name} (${entry.id})`);
  const body = encodeURIComponent(buildDataMessage(entry));
  const toParam = entry.gmail ? `&to=${encodeURIComponent(entry.gmail)}` : "";
  return `https://mail.google.com/mail/?view=cm&fs=1${toParam}&su=${subject}&body=${body}`;
}

function updateDueAuto() {
  const fees = parseFloat(fieldFees.value);
  const paid = parseFloat(fieldPaid.value);
  if (Number.isNaN(fees) && Number.isNaN(paid)) {
    fieldDue.value = "";
    return;
  }
  const safeFees = Number.isNaN(fees) ? 0 : fees;
  const safePaid = Number.isNaN(paid) ? 0 : paid;
  const due = Math.max(0, safeFees - safePaid);
  fieldDue.value = Number.isInteger(due) ? String(due) : due.toFixed(2);
}

function updateKpis(records) {
  let totalFees = 0;
  let totalPaid = 0;
  let totalDue = 0;
  for (const item of records) {
    totalFees += Number(item.fees) || 0;
    totalPaid += Number(item.paid) || 0;
    totalDue += Number(item.due) || 0;
  }
  kpiTotalStudents.textContent = String(records.length);
  kpiTotalFees.textContent = formatMoney(totalFees);
  kpiTotalPaid.textContent = formatMoney(totalPaid);
  kpiTotalDue.textContent = formatMoney(totalDue);
}

function renderRecords() {
  updateKpis(recordsCache);

  const q = recordsSearch.value.trim().toLowerCase();
  const statusFilter = dueFilter.value;

  const filtered = recordsCache.filter((item) => {
    const dueVal = Number(item.due) || 0;
    if (statusFilter === "due" && dueVal <= 0) return false;
    if (statusFilter === "paid" && dueVal > 0) return false;
    if (!q) return true;
    return [item.id, item.name, item.address, item.phone, item.gmail || "", item.dob, item.course]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });

  recordsCount.textContent = String(recordsCache.length);

  if (filtered.length === 0) {
    recordsTableBody.innerHTML = `
      <tr>
        <td colspan="12" class="empty-row">
          ${recordsCache.length === 0 ? "No student records yet. Add your first student above." : "No matching records found."}
        </td>
      </tr>
    `;
    return;
  }

  recordsTableBody.innerHTML = filtered
    .map((item) => {
      const waUrl = buildWhatsappUrl(item);
      const smsUrl = buildSmsUrl(item);
      const gmailUrl = buildGmailUrl(item);
      const dueAmount = Number(item.due) || 0;
      const duePillClass = dueAmount > 0 ? "due-pill due-pill-pending" : "due-pill due-pill-clear";

      return `
      <tr>
        <td><strong>${escapeHtml(item.id)}</strong></td>
        <td>${escapeHtml(item.name)}</td>
        <td class="address-cell" title="${escapeHtml(item.address)}">${escapeHtml(item.address)}</td>
        <td>${escapeHtml(item.phone)}</td>
        <td>${escapeHtml(item.gmail || "-")}</td>
        <td>${escapeHtml(item.dob)}</td>
        <td>${escapeHtml(item.course)}</td>
        <td>${escapeHtml(formatMoney(item.fees))}</td>
        <td>${escapeHtml(formatMoney(item.paid))}</td>
        <td><span class="${duePillClass}">${escapeHtml(formatMoney(dueAmount))}</span></td>
        <td>
          <div class="row-actions">
            <a href="${escapeHtml(waUrl)}" target="_blank" rel="noopener noreferrer" class="row-action-link row-wa-link">WhatsApp</a>
            <a href="${escapeHtml(smsUrl)}" class="row-action-link row-sms-link" data-id="${escapeHtml(item.id)}">SMS</a>
            <a href="${escapeHtml(gmailUrl)}" target="_blank" rel="noopener noreferrer" class="row-action-link row-gmail-link">Gmail</a>
          </div>
        </td>
        <td>
          <div class="row-actions">
            <button type="button" class="row-edit-btn" data-id="${escapeHtml(item.id)}">Edit</button>
            <button type="button" class="row-delete-btn" data-id="${escapeHtml(item.id)}">Delete</button>
          </div>
        </td>
      </tr>
    `;
    })
    .join("");
}

async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

async function fetchHealthAndStudents() {
  try {
    const health = await apiRequest("/api/health");
    setDbStatus(Boolean(health.ok), health.message || "Connected to MySQL");
  } catch (err) {
    setDbStatus(false, "MySQL server unreachable — run server.py on port 8092");
  }

  try {
    const data = await apiRequest("/api/students");
    recordsCache = Array.isArray(data.students) ? data.students : [];
    refreshLookupSuggestions();
    renderRecords();
    if (!editingOriginalId) {
      fieldId.value = generateNextId();
    }
  } catch (err) {
    recordsTableBody.innerHTML = `
      <tr>
        <td colspan="12" class="empty-row">${escapeHtml(err.message)}</td>
      </tr>
    `;
  }
}

function refreshLookupSuggestions() {
  const options = [];
  for (const item of recordsCache) {
    options.push(`<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)} (${escapeHtml(item.course)})</option>`);
    options.push(`<option value="${escapeHtml(item.name)}">${escapeHtml(item.id)} • ${escapeHtml(item.course)}</option>`);
  }
  studentLookupList.innerHTML = options.join("");
}

async function findAndLoadStudent() {
  const raw = lookupQuery.value.trim();
  if (!raw) {
    showToast("Enter a Student ID or Name to load.");
    lookupQuery.focus();
    return;
  }

  try {
    const data = await apiRequest(`/api/students?q=${encodeURIComponent(raw)}`);
    const matches = Array.isArray(data.students) ? data.students : [];
    if (matches.length === 0) {
      lookupMatches.classList.add("hidden");
      lookupMatches.innerHTML = "";
      showToast(`No student found matching "${raw}".`);
      return;
    }

    const lower = raw.toLowerCase();
    const exactId = matches.find((m) => m.id.toLowerCase() === lower);
    if (exactId) {
      enterEditMode(exactId);
      showToast(`Retrieved ${exactId.id} (${exactId.name}) — ready to send or update.`);
      return;
    }

    const exactNames = matches.filter((m) => m.name.toLowerCase() === lower);
    if (exactNames.length === 1) {
      enterEditMode(exactNames[0]);
      showToast(`Retrieved ${exactNames[0].id} (${exactNames[0].name}) — ready to send or update.`);
      return;
    }

    if (matches.length === 1) {
      enterEditMode(matches[0]);
      showToast(`Retrieved ${matches[0].id} (${matches[0].name}) — ready to send or update.`);
      return;
    }

    const choices = exactNames.length > 1 ? exactNames : matches;
    lookupMatches.innerHTML =
      `<span style="font-size:0.82rem;font-weight:700;color:var(--navy);">Multiple matches — select one to retrieve:</span>` +
      choices
        .map(
          (m) =>
            `<button type="button" class="lookup-match-btn" data-id="${escapeHtml(m.id)}">${escapeHtml(m.id)} — ${escapeHtml(m.name)} (${escapeHtml(m.course)})</button>`
        )
        .join("");
    lookupMatches.classList.remove("hidden");
  } catch (err) {
    showToast(err.message);
  }
}

function exitEditMode() {
  editingOriginalId = null;
  formHeading.textContent = "Add New Student Record";
  submitBtn.textContent = "Save Student Record";
  editModeBanner.classList.add("hidden");
  editModeIdLabel.textContent = "";
}

function enterEditMode(record) {
  editingOriginalId = record.id;
  fieldId.value = record.id;
  fieldName.value = record.name;
  fieldAddress.value = record.address;
  fieldPhone.value = record.phone;
  fieldGmail.value = record.gmail || "";
  fieldDob.value = record.dob;
  fieldCourse.value = record.course;
  fieldFees.value = record.fees;
  fieldPaid.value = record.paid;
  fieldDue.value = record.due;

  formHeading.textContent = `Update or Message Student (${record.id})`;
  submitBtn.textContent = "Update Record";
  editModeIdLabel.textContent = record.id;
  editModeBanner.classList.remove("hidden");
  lookupMatches.classList.add("hidden");
  lookupMatches.innerHTML = "";
  formError.classList.add("hidden");

  showReceipt(record, "retrieved");
  formReceipt.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function readAndValidateForm() {
  const id = fieldId.value.trim();
  const name = fieldName.value.trim();
  const address = fieldAddress.value.trim();
  const phone = fieldPhone.value.trim();
  const gmail = fieldGmail.value.trim();
  const dob = fieldDob.value;
  const course = fieldCourse.value;
  const feesNum = parseFloat(fieldFees.value);
  const paidNum = parseFloat(fieldPaid.value);
  const dueNum = fieldDue.value === "" ? Math.max(0, feesNum - paidNum) : parseFloat(fieldDue.value);

  if (!id || !name || !address || !phone || !gmail || !dob || !course || Number.isNaN(feesNum) || Number.isNaN(paidNum) || Number.isNaN(dueNum)) {
    formError.textContent = "Please fill in all fields: ID, Name, Address, Phone Number, Gmail, Date of Birth, Course, Fees, Paid, and Due.";
    formError.classList.remove("hidden");
    return null;
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gmail)) {
    formError.textContent = "Please enter a valid Gmail address.";
    formError.classList.remove("hidden");
    return null;
  }

  const { digits } = normalizePhones(phone);
  if (digits.length < 10) {
    formError.textContent = "Please enter a valid 10-digit mobile number for WhatsApp / SMS.";
    formError.classList.remove("hidden");
    return null;
  }

  if (feesNum < 0 || paidNum < 0 || dueNum < 0) {
    formError.textContent = "Fees, Paid, and Due amounts cannot be negative.";
    formError.classList.remove("hidden");
    return null;
  }

  formError.classList.add("hidden");
  return {
    id,
    name,
    address,
    phone,
    gmail,
    dob,
    course,
    fees: feesNum,
    paid: paidNum,
    due: dueNum
  };
}

function getSelectedForwardMethod() {
  const checked = document.querySelector('input[name="forwardMethod"]:checked');
  return checked ? checked.value : "none";
}

function showReceipt(entry, mode) {
  const messageText = buildDataMessage(entry);
  latestReceiptMessage = messageText;
  receiptMsgPreview.textContent = messageText;

  if (mode === "retrieved") {
    receiptHeadline.textContent = "Retrieved Student Data — Ready to Send via WhatsApp, SMS, or Email";
  } else if (mode === true || mode === "updated") {
    receiptHeadline.textContent = "Student Record Updated in MySQL";
  } else {
    receiptHeadline.textContent = "Student Record Saved to MySQL";
  }
  receiptIdBadge.textContent = entry.id;
  receiptWhatsappBtn.href = buildWhatsappUrl(entry);
  receiptSmsBtn.href = buildSmsUrl(entry);
  receiptGmailBtn.href = buildGmailUrl(entry);

  receiptSummary.innerHTML = `
    <div><strong>ID:</strong> ${escapeHtml(entry.id)}</div>
    <div><strong>Name:</strong> ${escapeHtml(entry.name)}</div>
    <div><strong>Phone:</strong> ${escapeHtml(entry.phone)}</div>
    <div><strong>Gmail:</strong> ${escapeHtml(entry.gmail || "-")}</div>
    <div><strong>DOB:</strong> ${escapeHtml(entry.dob)}</div>
    <div><strong>Course:</strong> ${escapeHtml(entry.course)}</div>
    <div><strong>Address:</strong> ${escapeHtml(entry.address)}</div>
    <div><strong>Fees:</strong> ${escapeHtml(formatMoney(entry.fees))}</div>
    <div><strong>Paid:</strong> ${escapeHtml(formatMoney(entry.paid))}</div>
    <div><strong>Due:</strong> ${escapeHtml(formatMoney(entry.due))}</div>
  `;
  formReceipt.classList.remove("hidden");
}

function triggerForward(entry, method, isUpdate) {
  if (method === "whatsapp") {
    showToast(`Opening WhatsApp for ${entry.name} (${entry.phone})...`);
    window.open(buildWhatsappUrl(entry), "_blank", "noopener,noreferrer");
  } else if (method === "sms") {
    copyTextQuietly(buildDataMessage(entry)).then((copied) => {
      showToast(
        copied
          ? `Opening SMS to ${entry.phone} (message copied — paste if box is blank)`
          : `Opening SMS to ${entry.phone}...`
      );
    });
    window.location.href = buildSmsUrl(entry);
  } else if (method === "gmail") {
    showToast(`Opening Gmail for ${entry.name}...`);
    window.open(buildGmailUrl(entry), "_blank", "noopener,noreferrer");
  } else {
    showToast(isUpdate ? `Updated ${entry.name} (${entry.id}) in MySQL` : `Saved ${entry.name} (${entry.id}) to MySQL`);
  }
}

function syncLiveReceiptInEditMode() {
  if (!editingOriginalId) return;
  const feesNum = parseFloat(fieldFees.value);
  const paidNum = parseFloat(fieldPaid.value);
  const dueNum = parseFloat(fieldDue.value);
  const draft = {
    id: fieldId.value.trim() || editingOriginalId,
    name: fieldName.value.trim(),
    address: fieldAddress.value.trim(),
    phone: fieldPhone.value.trim(),
    gmail: fieldGmail.value.trim(),
    dob: fieldDob.value,
    course: fieldCourse.value,
    fees: Number.isNaN(feesNum) ? 0 : feesNum,
    paid: Number.isNaN(paidNum) ? 0 : paidNum,
    due: Number.isNaN(dueNum) ? 0 : dueNum
  };
  showReceipt(draft, "retrieved");
}

fieldFees.addEventListener("input", () => {
  updateDueAuto();
  syncLiveReceiptInEditMode();
});
fieldPaid.addEventListener("input", () => {
  updateDueAuto();
  syncLiveReceiptInEditMode();
});
[fieldId, fieldName, fieldPhone, fieldGmail, fieldCourse, fieldDue].forEach((el) => {
  el.addEventListener("input", syncLiveReceiptInEditMode);
  el.addEventListener("change", syncLiveReceiptInEditMode);
});

generateIdBtn.addEventListener("click", () => {
  fieldId.value = generateNextId();
});

async function deleteStudentById(rawId, sourceInput) {
  const id = String(rawId || "").trim();
  if (!id) {
    formError.textContent = "Please enter a Student ID to delete (e.g. AIM-101).";
    formError.classList.remove("hidden");
    showToast("Enter a Student ID to delete.");
    if (sourceInput) sourceInput.focus();
    return;
  }

  formError.classList.add("hidden");
  try {
    const res = await apiRequest(`/api/students/${encodeURIComponent(id)}`, { method: "DELETE" });
    const deletedId = res.deleted || id;
    if (editingOriginalId && editingOriginalId.toLowerCase() === deletedId.toLowerCase()) {
      form.reset();
      exitEditMode();
    }
    if (sourceInput === lookupQuery) {
      lookupQuery.value = "";
    }
    lookupMatches.classList.add("hidden");
    lookupMatches.innerHTML = "";
    await fetchHealthAndStudents();
    showToast(`Deleted ${deletedId} from MySQL`);
  } catch (err) {
    formError.textContent = err.message;
    formError.classList.remove("hidden");
    showToast(err.message);
  }
}

lookupLoadBtn.addEventListener("click", findAndLoadStudent);
lookupDeleteBtn.addEventListener("click", () => deleteStudentById(lookupQuery.value, lookupQuery));
formDeleteByIdBtn.addEventListener("click", () => deleteStudentById(fieldId.value, fieldId));

lookupQuery.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    findAndLoadStudent();
  }
});

lookupMatches.addEventListener("click", (event) => {
  const btn = event.target.closest(".lookup-match-btn");
  if (!btn) return;
  const rec = recordsCache.find((item) => item.id === btn.dataset.id);
  if (rec) {
    enterEditMode(rec);
    showToast(`Retrieved ${rec.id} (${rec.name}) — ready to send or update.`);
  }
});

cancelEditBtn.addEventListener("click", () => {
  form.reset();
  exitEditMode();
  formReceipt.classList.add("hidden");
  fieldId.value = generateNextId();
  showToast("Edit cancelled.");
});

resetBtn.addEventListener("click", () => {
  setTimeout(() => {
    exitEditMode();
    formError.classList.add("hidden");
    fieldId.value = generateNextId();
  }, 0);
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const payload = readAndValidateForm();
  if (!payload) return;

  const forwardMethod = getSelectedForwardMethod();
  const isUpdate = Boolean(editingOriginalId);
  const previousLabel = submitBtn.textContent;
  submitBtn.disabled = true;
  submitBtn.textContent = isUpdate ? "Updating..." : "Saving...";

  try {
    const res = isUpdate
      ? await apiRequest(`/api/students/${encodeURIComponent(editingOriginalId)}`, {
          method: "PUT",
          body: JSON.stringify(payload)
        })
      : await apiRequest("/api/students", {
          method: "POST",
          body: JSON.stringify(payload)
        });

    const saved = res.student;
    await fetchHealthAndStudents();
    showReceipt(saved, isUpdate);

    form.reset();
    exitEditMode();
    fieldId.value = generateNextId();

    const radioToRestore = document.querySelector(`input[name="forwardMethod"][value="${forwardMethod}"]`);
    if (radioToRestore) {
      radioToRestore.checked = true;
    }

    triggerForward(saved, forwardMethod, isUpdate);
  } catch (err) {
    formError.textContent = err.message;
    formError.classList.remove("hidden");
  } finally {
    submitBtn.disabled = false;
    if (submitBtn.textContent === "Saving..." || submitBtn.textContent === "Updating...") {
      submitBtn.textContent = previousLabel;
    }
  }
});

receiptCopyMsgBtn.addEventListener("click", async () => {
  if (!latestReceiptMessage) return;
  const copied = await copyTextQuietly(latestReceiptMessage);
  showToast(copied ? "Student message copied!" : "Select and copy the message preview below.");
});

receiptSmsBtn.addEventListener("click", () => {
  if (!latestReceiptMessage) return;
  copyTextQuietly(latestReceiptMessage).then((copied) => {
    if (copied) {
      showToast("Opening SMS (message copied — paste if box is blank)");
    }
  });
});

recordsSearch.addEventListener("input", renderRecords);
dueFilter.addEventListener("change", renderRecords);

recordsTableBody.addEventListener("click", async (event) => {
  const smsLink = event.target.closest(".row-sms-link");
  if (smsLink) {
    const rec = recordsCache.find((item) => item.id === smsLink.dataset.id);
    if (rec) {
      copyTextQuietly(buildDataMessage(rec)).then((copied) => {
        if (copied) {
          showToast("Opening SMS (message copied — paste if box is blank)");
        }
      });
    }
    return;
  }

  const editBtn = event.target.closest(".row-edit-btn");
  if (editBtn) {
    const rec = recordsCache.find((item) => item.id === editBtn.dataset.id);
    if (rec) enterEditMode(rec);
    return;
  }

  const deleteBtn = event.target.closest(".row-delete-btn");
  if (deleteBtn) {
    await deleteStudentById(deleteBtn.dataset.id, null);
  }
});

exportCsvBtn.addEventListener("click", () => {
  if (recordsCache.length === 0) {
    showToast("No records to export yet.");
    return;
  }

  const headers = ["ID", "Name", "Address", "Phone Number", "Gmail", "Date of Birth", "Course", "Fees", "Paid", "Due"];
  const rows = recordsCache.map((item) =>
    [item.id, item.name, item.address, item.phone, item.gmail || "", item.dob, item.course, item.fees, item.paid, item.due]
      .map((val) => `"${String(val).replace(/"/g, '""')}"`)
      .join(",")
  );
  const csv = [headers.join(","), ...rows].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "aim-computers-students-mysql.csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast("Exported student records CSV.");
});

document.querySelectorAll(".copy-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const value = btn.dataset.copy;
    const copied = await copyTextQuietly(value);
    showToast(copied ? `Copied: ${value}` : `Contact: ${value}`);
  });
});

menuToggle.addEventListener("click", () => {
  const isOpen = navMenu.classList.toggle("open");
  menuToggle.setAttribute("aria-expanded", String(isOpen));
});

navMenu.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", () => {
    navMenu.classList.remove("open");
    menuToggle.setAttribute("aria-expanded", "false");
  });
});

document.getElementById("currentYear").textContent = new Date().getFullYear();
fetchHealthAndStudents();
