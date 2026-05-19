const defaultQuotes = [
    {
        author: "Anon z 2B",
        text: "Proszę pani, ja nie ściągałem, ja tylko synchronizowałem wiedzę.",
        date: "dzisiaj"
    },
    {
        author: "Biblioteka",
        text: "Najciszej było wtedy, kiedy ktoś powiedział: sprawdzian jest przełożony.",
        date: "wczoraj"
    }
];

const sessionStorageKey = "spottedSchoolActiveUser";

let users = [];
let remarks = [];
let quotes = [];
let activeUser = getActiveUserFromSession();
let userVotes = {}; // map 'quote:123' => 1 or -1

const quoteForm = document.querySelector("#quoteForm");
const quoteFeed = document.querySelector("#quoteFeed");
const quoteCounter = document.querySelector("#quoteCounter");
const quoteStatus = document.querySelector("#quoteStatus");
const remarkForm = document.querySelector("#remarkForm");
const remarkList = document.querySelector("#remarkList");
const remarkCounter = document.querySelector("#remarkCounter");
const remarkStatus = document.querySelector("#remarkStatus");
const rankingList = document.querySelector("#rankingList");
const rankingStatus = document.querySelector("#rankingStatus");
const loginForm = document.querySelector("#loginForm");
const loginState = document.querySelector("#loginState");
const loginStatus = document.querySelector("#loginStatus");
const logoutButton = document.querySelector("#logoutButton");
const loginButton = document.querySelector("#loginButton");
const signupButton = document.querySelector("#signupButton");
const loginPassword = document.querySelector("#loginPassword");
const passwordToggle = document.querySelector("#passwordToggle");
const deleteAllRemarksButton = document.querySelector("#deleteAllRemarksButton");
const remarkAdminActions = document.querySelector("#remarkAdminActions");
const userList = document.querySelector("#userList");
const chatWindow = document.querySelector("#chatWindow");
const chatForm = document.querySelector("#chatForm");
const chatText = document.querySelector("#chatText");
const chatStatus = document.querySelector("#chatStatus");
const chatLoginHint = document.querySelector("#chatLoginHint");

async function loadQuotes() {
    if (!quoteFeed) {
        return;
    }

    try {
        const payload = await apiRequest("list_quotes");
        quotes = payload.quotes;
    } catch (error) {
        quotes = defaultQuotes;
        showStatus(quoteStatus, error.message);
    }

    await loadUserVotes();
    renderQuotes();
}

function getActiveUserFromSession() {
    const stored = sessionStorage.getItem(sessionStorageKey);
    if (!stored) {
        return null;
    }

    try {
        return JSON.parse(stored);
    } catch (e) {
        return null;
    }
}

function setActiveUserToSession(user) {
    if (user) {
        sessionStorage.setItem(sessionStorageKey, JSON.stringify(user));
    } else {
        sessionStorage.removeItem(sessionStorageKey);
    }
}

async function apiRequest(action, data = {}) {
    if (window.location.protocol === "file:") {
        throw new Error("Funkcje Pages.dev nie działają po otwarciu pliku bezpośrednio. Uruchom stronę przez serwer lokalny lub Pages.dev.");
    }

    const apiPath = "/api";
    let response;
    try {
        response = await fetch(`${apiPath}?action=${encodeURIComponent(action)}`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(data),
            credentials: "same-origin"
        });
    } catch (error) {
        throw new Error("Nie można połączyć się z funkcją Pages.dev. Sprawdź wdrożenie i zmienne SUPABASE_URL oraz SUPABASE_SERVICE_ROLE_KEY.");
    }

    const responseText = await response.text();
    let payload;
    try {
        payload = JSON.parse(responseText);
    } catch (error) {
        const preview = responseText.trim().slice(0, 160) || `HTTP ${response.status}`;
        throw new Error(`Funkcja Pages.dev nie zwróciła JSON. Odpowiedź serwera: ${preview}`);
    }
    if (!response.ok || !payload.success) {
        throw new Error(payload.message || "Wystąpił błąd połączenia z bazą.");
    }

    return payload;
}

async function loadUsers() {
    if (!rankingList && !userList) {
        return;
    }

    try {
        const payload = await apiRequest("list_users");
        users = payload.users;
        renderRanking();
        renderUsers();
    } catch (error) {
        users = [];
        showStatus(loginStatus || rankingStatus, error.message);
        renderRanking();
    }
}

async function loadRemarks() {
    if (!remarkList) {
        return;
    }

    try {
        const payload = await apiRequest("list_remarks");
        remarks = payload.remarks;
        renderRemarks();
    } catch (error) {
        remarks = [];
        showStatus(remarkStatus, error.message);
        renderRemarks();
    }
}

async function loadUserVotes() {
    userVotes = {};
    if (!activeUser) return;
    try {
        const payload = await apiRequest('list_votes', { userId: activeUser.id });
        (payload.votes || []).forEach(v => {
            const key = `${v.item_type}:${v.item_id}`;
            userVotes[key] = Number(v.vote);
        });
    } catch (err) {
        // ignore
    }
}

async function loadMessages() {
    if (!chatWindow) {
        return;
    }

    try {
        const payload = await apiRequest("list_messages");
        renderMessages(payload.messages || []);
    } catch (error) {
        showStatus(chatStatus, error.message);
    }
}

function renderMessages(messages) {
    if (!chatWindow) {
        return;
    }

    chatWindow.innerHTML = "";
    if (messages.length === 0) {
        chatWindow.innerHTML = '<article class="post"><p class="meta">Brak wiadomości.</p></article>';
        return;
    }

    messages.forEach((message) => {
        const item = document.createElement("article");
        item.className = "post";
        item.innerHTML = `
            <div class="entry-signature">
                <div>
                    <strong>${escapeHtml(message.userName)}</strong>
                    <span class="meta">${escapeHtml(message.createdAt)}</span>
                </div>
            </div>
            <p class="entry-text">${escapeHtml(message.text)}</p>
        `;
        chatWindow.appendChild(item);
    });
    chatWindow.scrollTop = chatWindow.scrollHeight;
}

function updateChatAccess() {
    if (!chatForm || !chatLoginHint) {
        return;
    }
    if (activeUser) {
        chatForm.querySelector("button").disabled = false;
        chatLoginHint.textContent = "";
    } else {
        chatForm.querySelector("button").disabled = true;
        chatLoginHint.textContent = "Zaloguj się, aby wysyłać wiadomości.";
    }
}

function renderQuotes() {
    if (!quoteFeed || !quoteCounter) {
        return;
    }

    quoteFeed.innerHTML = "";
    quoteCounter.textContent = `${quotes.length} cytatów`;

    if (quotes.length === 0) {
        quoteFeed.innerHTML = '<article class="post"><p class="meta">Brak cytatów.</p></article>';
        return;
    }

    quotes.forEach((quote) => {
        const post = document.createElement("article");
        post.className = "post";

        const textElement = createExpandableText(quote.text);
        const signature = document.createElement("div");
        signature.className = "entry-signature";
        signature.innerHTML = `
            <div>
                <strong>~ ${escapeHtml(quote.author)}</strong>
                <span class="meta">${escapeHtml(quote.date)}</span>
            </div>
        `;

        const actions = document.createElement("div");
        actions.className = "post-actions";

        const likeBtn = document.createElement("button");
        likeBtn.type = "button";
        likeBtn.className = "btn btn-small";
        likeBtn.innerHTML = `👍 <span class="count">${quote.likes || 0}</span>`;
        likeBtn.disabled = !activeUser;
        const voteKey = `quote:${quote.id}`;
        if (userVotes[voteKey] === 1) likeBtn.classList.add('active','liked');
        likeBtn.addEventListener("click", async () => {
            if (!activeUser) { showStatus(quoteStatus, "Zaloguj się, aby głosować."); return; }
            try {
                await apiRequest("like_quote", { userId: activeUser.id, quoteId: quote.id });
                await loadUserVotes();
                await loadQuotes();
            } catch (err) { showStatus(quoteStatus, err.message); }
        });

        const dislikeBtn = document.createElement("button");
        dislikeBtn.type = "button";
        dislikeBtn.className = "btn btn-small";
        dislikeBtn.innerHTML = `👎 <span class="count">${quote.dislikes || 0}</span>`;
        dislikeBtn.disabled = !activeUser;
        if (userVotes[voteKey] === -1) dislikeBtn.classList.add('active','disliked');
        dislikeBtn.addEventListener("click", async () => {
            if (!activeUser) { showStatus(quoteStatus, "Zaloguj się, aby głosować."); return; }
            try {
                await apiRequest("dislike_quote", { userId: activeUser.id, quoteId: quote.id });
                await loadUserVotes();
                await loadQuotes();
            } catch (err) { showStatus(quoteStatus, err.message); }
        });

        actions.appendChild(likeBtn);
        actions.appendChild(dislikeBtn);
        signature.appendChild(actions);

        if (activeUser && activeUser.isAdmin) {
            const deleteButton = document.createElement("button");
            deleteButton.type = "button";
            deleteButton.className = "btn btn-danger btn-small";
            deleteButton.textContent = "Usuń";
            deleteButton.addEventListener("click", () => deleteQuote(quote.id));
            signature.appendChild(deleteButton);
        }

        post.appendChild(textElement);
        post.appendChild(signature);
        quoteFeed.appendChild(post);
    });
}

function renderRanking() {
    if (!rankingList) {
        return;
    }

    rankingList.innerHTML = "";

    if (users.length === 0) {
        rankingList.innerHTML = '<article class="rank-item"><p class="meta">Brak kont w bazie albo problem z połączeniem MySQL.</p></article>';
        return;
    }

    // Create table header
    const header = document.createElement("div");
    header.className = "rank-table-header";
    header.innerHTML = `
        <div class="rank-col-pos">#</div>
        <div class="rank-col-name">Nazwa</div>
        <div class="rank-col-rank">Ranga</div>
        <div class="rank-col-role">Rola</div>
        <div class="rank-col-score">Punkty</div>
    `;
    rankingList.appendChild(header);

    [...users]
        .sort((a, b) => b.points - a.points)
        .forEach((user, index) => {
            const item = document.createElement("div");
            item.className = "rank-row";
            item.innerHTML = `
                <div class="rank-col-pos"><span class="place">${index + 1}</span></div>
                <div class="rank-col-name"><strong>${escapeHtml(user.name)}</strong></div>
                <div class="rank-col-rank"><span class="meta">${escapeHtml(user.rank || 0)}</span></div>
                <div class="rank-col-role"><span class="meta">${escapeHtml(user.role || 'user')}</span></div>
                <div class="rank-col-score"><span class="score">${user.points}</span></div>
            `;
            rankingList.appendChild(item);
        });
}

function renderUsers() {
    if (loginState) {
        loginState.textContent = activeUser ? `Zalogowano: ${activeUser.name}` : "Nie zalogowano";
    }

    if (!userList) {
        return;
    }

    userList.innerHTML = "";

    if (users.length === 0) {
        userList.innerHTML = '<article class="user-item"><p class="meta">Baza kont jest pusta.</p></article>';
        return;
    }

    users.forEach((user) => {
        const item = document.createElement("article");
        item.className = "user-item";
        item.innerHTML = `
            <div>
                <strong>${escapeHtml(user.name)}</strong>
                <p class="meta">Rola: ${escapeHtml(user.role || 'user')}</p>
                <p class="meta">Ranga: ${escapeHtml(user.rank || 0)}</p>
            </div>
            <span class="pill">${user.points} pkt</span>
        `;
        userList.appendChild(item);
    });
}

function showStatus(element, message) {
    if (element) {
        element.textContent = message;
    }
}

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    }[char]));
}

function createExpandableText(text, maxLength = 240) {
    const container = document.createElement("div");
    container.className = "entry-text";

    const safeText = String(text);
    if (safeText.length <= maxLength) {
        container.textContent = safeText;
        return container;
    }

    const preview = document.createElement("span");
    preview.textContent = `${safeText.slice(0, maxLength)}...`;

    const fullText = document.createElement("span");
    fullText.textContent = safeText;
    fullText.hidden = true;

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "btn btn-small";
    toggle.textContent = "Pokaż więcej";
    toggle.addEventListener("click", () => {
        const expanded = fullText.hidden;
        fullText.hidden = !expanded;
        preview.hidden = expanded;
        toggle.textContent = expanded ? "Pokaż mniej" : "Pokaż więcej";
    });

    container.append(preview, fullText, toggle);
    return container;
}

if (quoteForm) {
    quoteForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const formData = new FormData(quoteForm);
        const author = formData.get("quoteAuthor").trim();
        const text = formData.get("quoteText").trim();

        if (!author || !text) {
            showStatus(quoteStatus, "Uzupełnij podpis i treść cytatu.");
            return;
        }

        try {
            await apiRequest("add_quote", { author, text });
            quoteForm.reset();
            await loadQuotes();

            if (!activeUser) {
                showStatus(quoteStatus, "Cytat dodany. Zaloguj się, aby zdobywać punkty w rankingu.");
                return;
            }

            await apiRequest("add_points", { name: activeUser.name, points: 5 });
            showStatus(quoteStatus, "Cytat dodany. Ranking zaktualizowany.");
        } catch (error) {
            showStatus(quoteStatus, error.message);
        }
    });
}

if (remarkForm) {
    const remarkStudentInput = document.querySelector("#remarkStudent");
    if (remarkStudentInput && activeUser) {
        remarkStudentInput.value = activeUser.name;
    }

    remarkForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const formData = new FormData(remarkForm);
        const studentName = formData.get("remarkStudent").trim();
        const text = formData.get("remarkText").trim();

        if (!studentName || !text) {
            showStatus(remarkStatus, "Uzupełnij treść uwagi i podpis.");
            return;
        }

        try {
            await apiRequest("add_remark", { studentName, text });
            remarkForm.reset();
            if (remarkStudentInput && activeUser) {
                remarkStudentInput.value = activeUser.name;
            }
            await loadRemarks();
            showStatus(remarkStatus, "Uwaga została dodana do bazy.");
        } catch (error) {
            showStatus(remarkStatus, error.message);
        }
    });
}

// Reset button removed from the UI; server-side reset endpoint remains available if needed.

if (loginForm) {
    loginForm.addEventListener("submit", (event) => {
        event.preventDefault();
    });
}

async function handleLoginAction(isSignup = false) {
    if (!loginForm) return;
    
    const formData = new FormData(loginForm);
    const name = formData.get("loginName").trim();
    const password = formData.get("loginPassword");

    if (!name || !password) {
        showStatus(loginStatus, "Podaj nazwę użytkownika i hasło.");
        return;
    }

    try {
        const action = isSignup ? "signup" : "login";
        const payload = await apiRequest(action, { name, password });
        activeUser = payload.user;
        setActiveUserToSession(activeUser);
        
        if (isSignup) {
            showStatus(loginStatus, payload.created ? "Utworzono konto i zalogowano." : "Konto już istnieje. Zalogowano.");
        } else {
            showStatus(loginStatus, "Zalogowano.");
        }
        
        loginForm.reset();
        await loadUsers();
        await loadRemarks();
        renderAdminRemarkActions();
        updateChatAccess();
        if (chatWindow) {
            await loadMessages();
        }
    } catch (error) {
        showStatus(loginStatus, error.message);
    }
}

if (loginButton) {
    loginButton.addEventListener("click", () => handleLoginAction(false));
}

if (signupButton) {
    signupButton.addEventListener("click", () => handleLoginAction(true));
}

if (passwordToggle) {
    passwordToggle.addEventListener("click", () => {
        if (!loginPassword) {
            return;
        }
        const visible = loginPassword.type === "text";
        loginPassword.type = visible ? "password" : "text";
        passwordToggle.textContent = visible ? "👁" : "🙈";
        passwordToggle.setAttribute("aria-label", visible ? "Pokaż hasło" : "Ukryj hasło");
    });
}

if (logoutButton) {
    logoutButton.addEventListener("click", () => {
        activeUser = null;
        setActiveUserToSession(null);
        showStatus(loginStatus, "Wylogowano.");
        renderUsers();
        renderAdminRemarkActions();
        updateChatAccess();
    });
}

if (deleteAllRemarksButton) {
    deleteAllRemarksButton.addEventListener("click", async () => {
        if (!(activeUser && activeUser.isAdmin)) {
        }

        try {
            await apiRequest("delete_all_remarks", { adminId: activeUser.id });
            await loadRemarks();
            showStatus(remarkStatus, "Wszystkie uwagi zostały usunięte.");
        } catch (error) {
            showStatus(remarkStatus, error.message);
        }
    });
}

if (chatForm) {
    chatForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!activeUser) {
            showStatus(chatStatus, "Musisz być zalogowany, aby wysłać wiadomość.");
            return;
        }

        const formData = new FormData(chatForm);
        const text = formData.get("chatText").trim();
        if (!text) {
            showStatus(chatStatus, "Wpisz wiadomość.");
            return;
        }

        try {
            await apiRequest("add_message", {
                userId: activeUser.id,
                userName: activeUser.name,
                text
            });
            chatForm.reset();
            await loadMessages();
            showStatus(chatStatus, "Wiadomość wysłana.");
        } catch (error) {
            showStatus(chatStatus, error.message);
        }
    });
}

renderUsers();
loadUsers();
loadRemarks();
loadQuotes();
renderAdminRemarkActions();
updateChatAccess();
if (chatWindow) {
    loadMessages();
    setInterval(loadMessages, 5000);
}

async function deleteQuote(quoteId) {
    if (!(activeUser && activeUser.isAdmin)) {
        showStatus(quoteStatus, "Brak uprawnień administratora.");
        return;
    }

    try {
        await apiRequest("delete_quote", { adminId: activeUser.id, quoteId });
        await loadQuotes();
        showStatus(quoteStatus, "Cytat został usunięty.");
    } catch (error) {
        showStatus(quoteStatus, error.message);
    }
}

async function deleteRemark(remarkId) {
    if (!(activeUser && activeUser.isAdmin)) {
        showStatus(remarkStatus, "Brak uprawnień administratora.");
        return;
    }

    try {
        await apiRequest("delete_remark", { adminId: activeUser.id, remarkId });
        await loadRemarks();
        showStatus(remarkStatus, "Uwaga została usunięta.");
    } catch (error) {
        showStatus(remarkStatus, error.message);
    }
}

function renderAdminRemarkActions() {
    if (!remarkAdminActions) {
        return;
    }
    remarkAdminActions.hidden = !(activeUser && activeUser.isAdmin);
}

function renderRemarks() {
    if (!remarkList) {
        return;
    }

    remarkList.innerHTML = "";
    if (remarkCounter) {
        remarkCounter.textContent = `${remarks.length} uwag`;
    }

    if (remarks.length === 0) {
        remarkList.innerHTML = '<article class="remark"><p class="meta">Nie ma jeszcze żadnych uwag w bazie.</p></article>';
        return;
    }

    remarks.forEach((remark) => {
        const item = document.createElement("article");
        item.className = "remark";

        const textElement = createExpandableText(remark.text);
        const signature = document.createElement("div");
        signature.className = "entry-signature";
        signature.innerHTML = `
            <div>
                <strong>~ ${escapeHtml(remark.studentName)}</strong>
                <span class="meta">${escapeHtml(remark.createdAt)}</span>
            </div>
        `;

        const actions = document.createElement("div");
        actions.className = "post-actions";

        const likeBtn = document.createElement("button");
        likeBtn.type = "button";
        likeBtn.className = "btn btn-small";
        likeBtn.innerHTML = `👍 <span class="count">${remark.likes || 0}</span>`;
        likeBtn.disabled = !activeUser;
        const rKey = `remark:${remark.id}`;
        if (userVotes[rKey] === 1) likeBtn.classList.add('active','liked');
        likeBtn.addEventListener("click", async () => {
            if (!activeUser) { showStatus(remarkStatus, "Zaloguj się, aby głosować."); return; }
            try {
                await apiRequest("like_remark", { userId: activeUser.id, remarkId: remark.id });
                await loadUserVotes();
                await loadRemarks();
            } catch (err) { showStatus(remarkStatus, err.message); }
        });

        const dislikeBtn = document.createElement("button");
        dislikeBtn.type = "button";
        dislikeBtn.className = "btn btn-small";
        dislikeBtn.innerHTML = `👎 <span class="count">${remark.dislikes || 0}</span>`;
        dislikeBtn.disabled = !activeUser;
        if (userVotes[rKey] === -1) dislikeBtn.classList.add('active','disliked');
        dislikeBtn.addEventListener("click", async () => {
            if (!activeUser) { showStatus(remarkStatus, "Zaloguj się, aby głosować."); return; }
            try {
                await apiRequest("dislike_remark", { userId: activeUser.id, remarkId: remark.id });
                await loadUserVotes();
                await loadRemarks();
            } catch (err) { showStatus(remarkStatus, err.message); }
        });

        actions.appendChild(likeBtn);
        actions.appendChild(dislikeBtn);
        signature.appendChild(actions);

        if (activeUser && activeUser.isAdmin) {
            const deleteButton = document.createElement("button");
            deleteButton.type = "button";
            deleteButton.className = "btn btn-danger btn-small";
            deleteButton.textContent = "Usuń";
            deleteButton.addEventListener("click", () => deleteRemark(remark.id));
            signature.appendChild(deleteButton);
        }

        item.appendChild(textElement);
        item.appendChild(signature);
        remarkList.appendChild(item);
    });
}
