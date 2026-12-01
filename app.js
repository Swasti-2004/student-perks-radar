const authSection = document.getElementById("authSection");
const offersSection = document.getElementById("offersSection");
const controlsBar = document.getElementById("controlsBar");
const userBar = document.getElementById("userBar");

const userNameEl = document.getElementById("userName");
const userCollegeEl = document.getElementById("userCollege");
const logoutBtn = document.getElementById("logoutBtn");

const loginTabBtn = document.getElementById("loginTabBtn");
const signupTabBtn = document.getElementById("signupTabBtn");
const loginForm = document.getElementById("loginForm");
const signupForm = document.getElementById("signupForm");
const loginError = document.getElementById("loginError");
const signupError = document.getElementById("signupError");
const otpStep = document.getElementById("otpStep");
const otpNotice = document.getElementById("otpNotice");
const sendOtpBtn = document.getElementById("sendOtpBtn");
const verifyOtpBtn = document.getElementById("verifyOtpBtn");

const offersGrid = document.getElementById("offersGrid");
const searchInput = document.getElementById("searchInput");
const categoryFilters = document.getElementById("categoryFilters");
const resultsCount = document.getElementById("resultsCount");
const showExpiredToggle = document.getElementById("showExpiredToggle");
const fetchLiveBtn = document.getElementById("fetchLiveBtn");
const liveStatusMsg = document.getElementById("liveStatusMsg");

let allOffers = [];
let selectedCategory = "All";

function showError(element, message) {
  element.textContent = message;
  element.classList.remove("hidden");
}

function clearError(element) {
  element.textContent = "";
  element.classList.add("hidden");
}

function switchAuthTab(mode) {
  const isLogin = mode === "login";
  loginTabBtn.classList.toggle("active", isLogin);
  signupTabBtn.classList.toggle("active", !isLogin);
  loginForm.classList.toggle("hidden", !isLogin);
  signupForm.classList.toggle("hidden", isLogin);
  clearError(loginError);
  clearError(signupError);
  clearError(otpNotice);
}

function updateUserUI(sessionData) {
  const { user } = sessionData;

  userNameEl.textContent = user.name;
  userCollegeEl.textContent = `${user.college} · ${user.email}`;

  authSection.classList.add("hidden");
  userBar.classList.remove("hidden");
  controlsBar.classList.remove("hidden");
  offersSection.classList.remove("hidden");
}

function showLoggedOutUI() {
  allOffers = [];
  authSection.classList.remove("hidden");
  userBar.classList.add("hidden");
  controlsBar.classList.add("hidden");
  offersSection.classList.add("hidden");
}

function getOfferStatus(expiresAt) {
  if (!expiresAt) {
    return { label: "Active", className: "badge-active", isExpired: false };
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const expiryDate = new Date(`${expiresAt}T00:00:00`);
  const diffDays = Math.ceil((expiryDate - today) / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return { label: "Expired", className: "badge-expired", isExpired: true };
  }
  if (diffDays <= 14) {
    return { label: `Ends in ${diffDays}d`, className: "badge-soon", isExpired: false };
  }
  return { label: `Until ${expiresAt}`, className: "badge-active", isExpired: false };
}

function renderCategories(offers) {
  const categories = ["All", ...new Set(offers.map((offer) => offer.category))];
  categoryFilters.innerHTML = "";

  categories.forEach((category) => {
    const button = document.createElement("button");
    button.className = `filter-btn ${category === selectedCategory ? "active" : ""}`;
    button.textContent = category;
    button.addEventListener("click", () => {
      selectedCategory = category;
      renderCategories(allOffers);
      renderOffers();
    });
    categoryFilters.appendChild(button);
  });
}

function createOfferCard(offer, status) {
  const card = document.createElement("article");
  card.className = "card";

  card.innerHTML = `
    <div>
      <div class="card-top">
        <div>
          <div class="provider"></div>
          <h2></h2>
        </div>
        <span class="badge ${status.className}"></span>
      </div>
      <p class="benefit"></p>
    </div>

    <div>
      <div class="meta">
        <span class="tag category-tag"></span>
        <span class="tag eligibility-tag"></span>
        ${offer.source === "auto-fetched" ? '<span class="tag tag-redeemed">Live</span>' : ""}
      </div>
    </div>

    <a class="claim-btn" target="_blank" rel="noopener noreferrer">
      Claim Offer &rarr;
    </a>
  `;

  card.querySelector(".provider").textContent = offer.provider;
  card.querySelector("h2").textContent = offer.title;
  card.querySelector(".badge").textContent = status.label;
  card.querySelector(".benefit").textContent = offer.benefit;
  card.querySelector(".category-tag").textContent = offer.category;
  card.querySelector(".eligibility-tag").textContent = offer.eligibility;
  card.querySelector(".claim-btn").href = offer.url;

  return card;
}

function renderOffers() {
  const query = searchInput.value.trim().toLowerCase();
  const showExpired = showExpiredToggle.checked;

  const filtered = allOffers.filter((offer) => {
    const status = getOfferStatus(offer.expiresAt);
    if (!showExpired && status.isExpired) return false;

    const matchesCategory =
      selectedCategory === "All" || offer.category === selectedCategory;

    const searchableText =
      `${offer.title} ${offer.provider} ${offer.benefit} ${offer.category} ${offer.eligibility}`.toLowerCase();
    const matchesSearch = !query || searchableText.includes(query);

    return matchesCategory && matchesSearch;
  });

  offersGrid.innerHTML = "";
  resultsCount.textContent = `Showing ${filtered.length} offer${filtered.length === 1 ? "" : "s"}`;

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "No matching student offers found. Try another search or category.";
    offersGrid.appendChild(empty);
    return;
  }

  filtered.forEach((offer) => {
    const status = getOfferStatus(offer.expiresAt);
    offersGrid.appendChild(createOfferCard(offer, status));
  });
}

async function loadOffers() {
  const response = await fetch("/api/offers");
  if (!response.ok) {
    throw new Error("Could not load offers");
  }
  allOffers = await response.json();
  renderCategories(allOffers);
  renderOffers();
}

async function init() {
  try {
    const response = await fetch("/api/me");
    if (!response.ok) {
      showLoggedOutUI();
      return;
    }
    const sessionData = await response.json();
    updateUserUI(sessionData);
    await loadOffers();
  } catch (error) {
    console.error("Initialization error:", error);
    showLoggedOutUI();
  }
}

loginTabBtn.addEventListener("click", () => switchAuthTab("login"));
signupTabBtn.addEventListener("click", () => switchAuthTab("signup"));

sendOtpBtn.addEventListener("click", async () => {
  clearError(loginError);
  clearError(otpNotice);

  const email = document.getElementById("loginEmail").value.trim();
  if (!email) {
    showError(loginError, "Please enter your student email first.");
    return;
  }

  sendOtpBtn.disabled = true;
  sendOtpBtn.textContent = "Sending OTP...";

  try {
    const response = await fetch("/api/send-otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const data = await response.json();
    if (!response.ok) {
      showError(loginError, data.error || "Could not send OTP.");
      sendOtpBtn.textContent = "Send OTP";
      return;
    }

    otpStep.classList.remove("hidden");
    verifyOtpBtn.classList.remove("hidden");
    sendOtpBtn.textContent = "Resend OTP";
    showError(
      otpNotice,
      data.devOtp ? `${data.message} (Dev OTP: ${data.devOtp})` : data.message
    );
  } catch (error) {
    showError(loginError, "Failed to send OTP. Please try again.");
    sendOtpBtn.textContent = "Send OTP";
  } finally {
    sendOtpBtn.disabled = false;
  }
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearError(loginError);

  const email = document.getElementById("loginEmail").value.trim();
  const code = document.getElementById("loginOtp").value.trim();
  if (!code) {
    showError(loginError, "Please enter the 6-digit OTP sent to your email.");
    return;
  }

  const response = await fetch("/api/verify-otp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, code }),
  });

  const data = await response.json();
  if (!response.ok) {
    showError(loginError, data.error || "OTP verification failed.");
    return;
  }

  updateUserUI(data);
  await loadOffers();
});

signupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearError(signupError);

  const name = document.getElementById("signupName").value;
  const college = document.getElementById("signupCollege").value;
  const email = document.getElementById("signupEmail").value;
  const password = document.getElementById("signupPassword").value;

  const response = await fetch("/api/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, college, email, password }),
  });

  const data = await response.json();
  if (!response.ok) {
    showError(signupError, data.error || "Sign up failed.");
    return;
  }

  updateUserUI(data);
  await loadOffers();
});

logoutBtn.addEventListener("click", async () => {
  await fetch("/api/logout", { method: "POST" });
  showLoggedOutUI();
});

searchInput.addEventListener("input", renderOffers);
showExpiredToggle.addEventListener("change", renderOffers);

fetchLiveBtn.addEventListener("click", async () => {
  fetchLiveBtn.disabled = true;
  fetchLiveBtn.textContent = "Checking live sources...";
  liveStatusMsg.classList.add("hidden");

  try {
    const response = await fetch("/api/fetch-live", { method: "POST" });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "Failed to fetch live offers.");
    }

    allOffers = data.offers;
    renderCategories(allOffers);
    renderOffers();

    const warningNote = data.errors?.length ? ` (Warnings: ${data.errors.join(", ")})` : "";
    liveStatusMsg.textContent =
      data.addedCount > 0
        ? `Added ${data.addedCount} new live offer(s)!${warningNote}`
        : `Checked live sources — no new offers found right now.${warningNote}`;
    liveStatusMsg.classList.remove("hidden");
  } catch (error) {
    liveStatusMsg.textContent = `Could not fetch live offers: ${error.message}`;
    liveStatusMsg.classList.remove("hidden");
  } finally {
    fetchLiveBtn.disabled = false;
    fetchLiveBtn.textContent = "Fetch Live Offers";
  }
});

init();
