import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getFirestore,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

// Shared Firebase project configuration for Number Pos
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyA4iwnXv4bSMW7GPT8bsz4JqWif_rD3oWY",
  authDomain: "gen-lang-client-0862528814.firebaseapp.com",
  projectId: "gen-lang-client-0862528814",
  storageBucket: "gen-lang-client-0862528814.firebasestorage.app",
  messagingSenderId: "743740715711",
};

const FIRESTORE_DATABASE_ID =
  "ai-studio-android-ventatie-049e5b0d-8384-4906-8c44-3dde48a211ed";

// Internal domain used to map admin usernames (e.g. Anthony0314 -> anthony0314@numberpos.admin)
// Passwords are stored securely in Firebase Authentication (never hardcoded in source code).
const USERNAME_DOMAIN = "numberpos.admin";
const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,40}$/;
const DEVICE_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app, FIRESTORE_DATABASE_ID);

const els = {
  userBar: document.getElementById("userBar"),
  userLabel: document.getElementById("userLabel"),
  loginForm: document.getElementById("loginForm"),
  usernameInput: document.getElementById("usernameInput"),
  passwordInput: document.getElementById("passwordInput"),
  signInBtn: document.getElementById("signInBtn"),
  signOutBtn: document.getElementById("signOutBtn"),
  restrictedSignOutBtn: document.getElementById("restrictedSignOutBtn"),
  copyUidBtn: document.getElementById("copyUidBtn"),
  retryAdminBtn: document.getElementById("retryAdminBtn"),
  restrictedUidBox: document.getElementById("restrictedUidBox"),
  authSection: document.getElementById("authSection"),
  authError: document.getElementById("authError"),
  restrictedSection: document.getElementById("restrictedSection"),
  restrictedText: document.getElementById("restrictedText"),
  dashboardSection: document.getElementById("dashboardSection"),
  statTotal: document.getElementById("statTotal"),
  statActive: document.getElementById("statActive"),
  statDownloaded: document.getElementById("statDownloaded"),
  statBlocked: document.getElementById("statBlocked"),
  createForm: document.getElementById("createLicenseForm"),
  deviceIdInput: document.getElementById("deviceIdInput"),
  holderNameInput: document.getElementById("holderNameInput"),
  notesInput: document.getElementById("notesInput"),
  createBtn: document.getElementById("createBtn"),
  formFeedback: document.getElementById("formFeedback"),
  searchInput: document.getElementById("searchInput"),
  licensesList: document.getElementById("licensesList"),
};

let currentUser = null;
let unsubscribeLicenses = null;
let allLicenses = [];
let activeFilter = "ALL";

function usernameToAuthEmail(rawInput) {
  const cleaned = rawInput.trim().toLowerCase();
  if (cleaned.includes("@")) {
    return cleaned;
  }
  return `${cleaned}@${USERNAME_DOMAIN}`;
}

function displayUsername(email) {
  if (!email) return "Administrador";
  const suffix = `@${USERNAME_DOMAIN}`;
  if (email.toLowerCase().endsWith(suffix)) {
    return email.slice(0, -suffix.length);
  }
  return email;
}

function generateLicenseKey() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]);
  return `NP-${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8, 12).join("")}`;
}

function showAuthError(message) {
  els.authError.textContent = message;
  els.authError.classList.remove("hidden");
}

function showFeedback(message, isError = false) {
  els.formFeedback.textContent = message;
  els.formFeedback.className = `alert ${isError ? "alert-error" : "alert-ok"}`;
}

function clearFeedback() {
  els.formFeedback.className = "alert hidden";
  els.formFeedback.textContent = "";
}

async function verifyAdminAccess(user) {
  try {
    const adminDoc = await getDoc(doc(db, "admins", user.uid));
    return adminDoc.exists();
  } catch {
    return false;
  }
}

function friendlyAuthError(err) {
  const code = err?.code || "";
  if (
    code === "auth/invalid-credential" ||
    code === "auth/wrong-password" ||
    code === "auth/user-not-found"
  ) {
    return "Usuario o contraseña incorrectos.";
  }
  if (code === "auth/operation-not-allowed") {
    return "Debes habilitar el método 'Correo electrónico/contraseña' en Firebase Console → Authentication → Sign-in method.";
  }
  if (code === "auth/too-many-requests") {
    return "Demasiados intentos fallidos. Espera unos minutos e intenta nuevamente.";
  }
  return err?.message || "No se pudo iniciar sesión.";
}

function renderLicenses() {
  const term = els.searchInput.value.trim().toLowerCase();
  const filtered = allLicenses.filter((item) => {
    if (activeFilter !== "ALL" && item.status !== activeFilter) return false;
    if (!term) return true;
    return (
      (item.holderName || "").toLowerCase().includes(term) ||
      (item.deviceId || "").toLowerCase().includes(term) ||
      (item.licenseKey || "").toLowerCase().includes(term) ||
      (item.notes || "").toLowerCase().includes(term)
    );
  });

  els.statTotal.textContent = String(allLicenses.length);
  els.statActive.textContent = String(
    allLicenses.filter((l) => l.status === "ACTIVA").length
  );
  els.statDownloaded.textContent = String(
    allLicenses.filter((l) => Boolean(l.downloadedByUid)).length
  );
  els.statBlocked.textContent = String(
    allLicenses.filter((l) => l.status === "BLOQUEADA").length
  );

  els.licensesList.replaceChildren();

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "card empty";
    empty.textContent = "No hay licencias que coincidan con el filtro actual.";
    els.licensesList.appendChild(empty);
    return;
  }

  for (const item of filtered) {
    const card = document.createElement("article");
    card.className = "license-item";

    const top = document.createElement("div");
    top.className = "license-top";

    const holder = document.createElement("div");
    holder.className = "license-holder";
    holder.textContent = item.holderName || "Sin nombre";

    const badge = document.createElement("span");
    const isActive = item.status === "ACTIVA";
    badge.className = `badge ${isActive ? "badge-active" : "badge-blocked"}`;
    badge.textContent = isActive ? "ACTIVA" : "BLOQUEADA";

    top.append(holder, badge);

    const meta = document.createElement("div");
    meta.className = "meta-row";

    const keyWrap = document.createElement("span");
    keyWrap.append("Clave: ");
    const keyVal = document.createElement("span");
    keyVal.className = "mono-text";
    keyVal.textContent = item.licenseKey || "";
    keyWrap.append(keyVal);

    const idWrap = document.createElement("span");
    idWrap.append("ID Dispositivo: ");
    const idVal = document.createElement("span");
    idVal.className = "mono-text";
    idVal.textContent = item.deviceId || "";
    idWrap.append(idVal);

    const statusWrap = document.createElement("span");
    statusWrap.textContent = item.downloadedByUid
      ? "Estado: Descargada y vinculada en dispositivo"
      : "Estado: Pendiente de descarga en teléfono";

    meta.append(keyWrap, idWrap, statusWrap);
    card.append(top, meta);

    if (item.notes) {
      const notesEl = document.createElement("div");
      notesEl.style.fontSize = "13px";
      notesEl.style.color = "var(--muted)";
      notesEl.textContent = `Nota: ${item.notes}`;
      card.append(notesEl);
    }

    const actions = document.createElement("div");
    actions.className = "actions-row";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "btn btn-outline";
    copyBtn.textContent = "Copiar clave";
    copyBtn.addEventListener("click", async () => {
      await navigator.clipboard.writeText(item.licenseKey || "");
      copyBtn.textContent = "Copiada";
      setTimeout(() => {
        copyBtn.textContent = "Copiar clave";
      }, 1500);
    });

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "btn btn-outline";
    toggleBtn.textContent = isActive ? "Bloquear" : "Reactivar";
    toggleBtn.addEventListener("click", async () => {
      toggleBtn.disabled = true;
      try {
        await updateDoc(doc(db, "licenses", item.deviceId), {
          status: isActive ? "BLOQUEADA" : "ACTIVA",
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        showFeedback(err.message || "Error al actualizar el estado.", true);
      } finally {
        toggleBtn.disabled = false;
      }
    });

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn btn-danger";
    deleteBtn.textContent = "Eliminar";
    deleteBtn.addEventListener("click", async () => {
      const ok = window.confirm(
        `¿Eliminar la licencia de "${item.holderName}" (${item.deviceId})? El teléfono perderá el acceso.`
      );
      if (!ok) return;
      deleteBtn.disabled = true;
      try {
        await deleteDoc(doc(db, "licenses", item.deviceId));
      } catch (err) {
        showFeedback(err.message || "Error al eliminar la licencia.", true);
      } finally {
        deleteBtn.disabled = false;
      }
    });

    actions.append(copyBtn, toggleBtn, deleteBtn);
    card.append(actions);
    els.licensesList.appendChild(card);
  }
}

function attachLicensesListener() {
  if (unsubscribeLicenses) unsubscribeLicenses();
  const q = query(collection(db, "licenses"), orderBy("createdAt", "desc"));
  unsubscribeLicenses = onSnapshot(
    q,
    (snapshot) => {
      allLicenses = snapshot.docs.map((d) => ({
        deviceId: d.id,
        ...d.data(),
      }));
      renderLicenses();
    },
    (err) => {
      showFeedback(
        `No se pudieron leer las licencias: ${err.message || "permiso denegado"}`,
        true
      );
    }
  );
}

async function handleSignedInUser(user) {
  els.userLabel.textContent = `Usuario: ${displayUsername(user.email)}`;
  els.userBar.classList.remove("hidden");
  els.authSection.classList.add("hidden");

  const isAdmin = await verifyAdminAccess(user);
  if (!isAdmin) {
    els.dashboardSection.classList.add("hidden");
    els.restrictedUidBox.textContent = user.uid;
    els.restrictedSection.classList.remove("hidden");
    return;
  }

  els.restrictedSection.classList.add("hidden");
  els.dashboardSection.classList.remove("hidden");
  attachLicensesListener();
}

els.loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  els.authError.classList.add("hidden");

  const rawUser = els.usernameInput.value.trim();
  const password = els.passwordInput.value;

  if (!rawUser || (!rawUser.includes("@") && !USERNAME_REGEX.test(rawUser))) {
    showAuthError("Ingresa un usuario válido (solo letras, números, punto o guion).");
    return;
  }
  if (!password || password.length < 6) {
    showAuthError("Ingresa tu contraseña.");
    return;
  }

  els.signInBtn.disabled = true;
  try {
    const authEmail = usernameToAuthEmail(rawUser);
    await signInWithEmailAndPassword(auth, authEmail, password);
    els.passwordInput.value = "";
  } catch (err) {
    showAuthError(friendlyAuthError(err));
  } finally {
    els.signInBtn.disabled = false;
  }
});

async function handleSignOut() {
  if (unsubscribeLicenses) {
    unsubscribeLicenses();
    unsubscribeLicenses = null;
  }
  await signOut(auth);
}

els.signOutBtn.addEventListener("click", handleSignOut);
els.restrictedSignOutBtn.addEventListener("click", handleSignOut);

els.copyUidBtn.addEventListener("click", async () => {
  if (!currentUser) return;
  await navigator.clipboard.writeText(currentUser.uid);
  els.copyUidBtn.textContent = "UID copiado";
  setTimeout(() => {
    els.copyUidBtn.textContent = "Copiar UID";
  }, 1500);
});

els.retryAdminBtn.addEventListener("click", async () => {
  if (!currentUser) return;
  els.retryAdminBtn.disabled = true;
  await handleSignedInUser(currentUser);
  els.retryAdminBtn.disabled = false;
});

els.createForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearFeedback();
  if (!currentUser) return;

  const deviceId = els.deviceIdInput.value.trim();
  const holderName = els.holderNameInput.value.trim().slice(0, 80);
  const notes = els.notesInput.value.trim().slice(0, 200);

  if (!DEVICE_ID_REGEX.test(deviceId)) {
    showFeedback(
      "El ID del dispositivo debe tener entre 8 y 64 caracteres (solo letras, números, - o _).",
      true
    );
    return;
  }
  if (!holderName) {
    showFeedback("Ingresa el nombre del vendedor o puesto.", true);
    return;
  }

  els.createBtn.disabled = true;
  try {
    const ref = doc(db, "licenses", deviceId);
    const existing = await getDoc(ref);

    if (existing.exists()) {
      const prev = existing.data();
      const key =
        prev.licenseKey && prev.licenseKey.length >= 8
          ? prev.licenseKey
          : generateLicenseKey();
      const updatePayload = {
        holderName,
        status: "ACTIVA",
        licenseKey: key,
        updatedAt: serverTimestamp(),
      };
      if (notes) {
        updatePayload.notes = notes;
      } else if ("notes" in prev) {
        updatePayload.notes = deleteField();
      }
      await updateDoc(ref, updatePayload);
      showFeedback(`Licencia ${key} reactivada para ${holderName}.`);
    } else {
      const key = generateLicenseKey();
      const payload = {
        deviceId,
        licenseKey: key,
        holderName,
        status: "ACTIVA",
        createdByUid: currentUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (notes) payload.notes = notes;
      await setDoc(ref, payload);
      showFeedback(`Licencia ${key} creada y activada para ${holderName}.`);
    }

    els.deviceIdInput.value = "";
    els.holderNameInput.value = "";
    els.notesInput.value = "";
  } catch (err) {
    showFeedback(err.message || "No se pudo guardar la licencia.", true);
  } finally {
    els.createBtn.disabled = false;
  }
});

document.querySelectorAll(".pill[data-filter]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document
      .querySelectorAll(".pill[data-filter]")
      .forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeFilter = btn.dataset.filter || "ALL";
    renderLicenses();
  });
});

els.searchInput.addEventListener("input", renderLicenses);

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  if (!user) {
    if (unsubscribeLicenses) {
      unsubscribeLicenses();
      unsubscribeLicenses = null;
    }
    els.userBar.classList.add("hidden");
    els.dashboardSection.classList.add("hidden");
    els.restrictedSection.classList.add("hidden");
    els.authSection.classList.remove("hidden");
    return;
  }

  await handleSignedInUser(user);
});
