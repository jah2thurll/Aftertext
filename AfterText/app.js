(() => {
  const cfg = window.AFTERTEXT_CONFIG || {};
  const authScreen = document.getElementById("auth-screen");
  const messengerScreen = document.getElementById("messenger-screen");
  const authForm = document.getElementById("auth-form");
  const authMessage = document.getElementById("auth-message");
  const authSubmit = document.getElementById("auth-submit");
  const loginTab = document.getElementById("login-tab");
  const signupTab = document.getElementById("signup-tab");
  const usernameInput = document.getElementById("auth-username");
  const passwordInput = document.getElementById("auth-password");
  const searchInput = document.getElementById("user-search");
  const searchResults = document.getElementById("search-results");
  const chatList = document.getElementById("chat-list");
  const messagesEl = document.getElementById("messages");
  const toast = document.getElementById("toast");

  let supabase = null, mode = "login", user = null, profile = null;
  let activeConversation = null, activePartner = null, messageChannel = null, listChannel = null;
  let searchTimer = null, toastTimer = null;

  const configured = cfg.supabaseUrl && cfg.supabaseAnonKey &&
    !cfg.supabaseUrl.includes("YOUR_") && !cfg.supabaseAnonKey.includes("YOUR_");

  function notify(message) {
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
  }
  function setAuthMessage(message, good = false) {
    authMessage.textContent = message;
    authMessage.style.color = good ? "#a8e6bf" : "#ffb7b7";
  }
  function cleanUsername(value) { return value.trim().toLowerCase(); }
  function validUsername(value) { return /^[a-zA-Z0-9_]{3,20}$/.test(value); }
  function emailAlias(username) { return `${cleanUsername(username)}@aftertext.invalid`; }
  function initials(username) { return (username || "?").slice(0, 1).toUpperCase(); }
  function timeLabel(value) {
    return new Date(value).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  function showApp() {
    authScreen.classList.add("hidden");
    messengerScreen.classList.remove("hidden");
    document.getElementById("my-username").textContent = "@" + profile.username;
    document.getElementById("my-avatar").textContent = initials(profile.username);
    loadChats();
    subscribeToChatList();
  }
  function showAuth() {
    messengerScreen.classList.add("hidden");
    authScreen.classList.remove("hidden");
  }
  function setMode(next) {
    mode = next;
    loginTab.classList.toggle("active", mode === "login");
    signupTab.classList.toggle("active", mode === "signup");
    authSubmit.textContent = mode === "login" ? "Log in" : "Create account";
    passwordInput.autocomplete = mode === "login" ? "current-password" : "new-password";
    setAuthMessage("");
  }
  loginTab.addEventListener("click", () => setMode("login"));
  signupTab.addEventListener("click", () => setMode("signup"));

  async function loadProfile() {
    const { data, error } = await supabase.from("profiles").select("id, username").eq("id", user.id).single();
    if (error || !data) throw new Error("Your profile could not be loaded. Check the database setup.");
    profile = data;
  }

  authForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!configured) {
      setAuthMessage("Set your Supabase URL and anon key in config.js first.");
      return;
    }
    const username = usernameInput.value.trim();
    const password = passwordInput.value;
    if (!validUsername(username)) {
      setAuthMessage("Use 3–20 letters, numbers or underscores for your username.");
      return;
    }
    if (password.length < 8) {
      setAuthMessage("Your password must be at least 8 characters.");
      return;
    }
    authSubmit.disabled = true;
    setAuthMessage(mode === "login" ? "Logging in..." : "Creating account...", true);
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: emailAlias(username), password,
          options: { data: { username: cleanUsername(username) } }
        });
        if (error) throw error;
        if (!data.session) throw new Error("Account created, but email confirmation is enabled. In Supabase, turn off email confirmations for this username-only demo setup, then try logging in.");
        user = data.user;
        await loadProfile();
        showApp();
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: emailAlias(username), password
        });
        if (error) throw new Error("Login failed. Check your username and password.");
        user = data.user;
        await loadProfile();
        showApp();
      }
    } catch (error) {
      setAuthMessage(error.message || "Something went wrong.");
    } finally {
      authSubmit.disabled = false;
    }
  });

  document.getElementById("logout-button").addEventListener("click", async () => {
    if (messageChannel) await supabase.removeChannel(messageChannel);
    if (listChannel) await supabase.removeChannel(listChannel);
    await supabase.auth.signOut();
    user = profile = activeConversation = activePartner = null;
    showAuth();
  });

  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    const term = searchInput.value.trim().replace(/^@/, "");
    if (term.length < 2) { searchResults.innerHTML = ""; return; }
    searchTimer = setTimeout(() => searchUsers(term), 220);
  });

  async function searchUsers(term) {
    const { data, error } = await supabase.from("profiles")
      .select("id, username").ilike("username", `%${term}%`).neq("id", user.id)
      .order("username").limit(10);
    if (error) { searchResults.innerHTML = `<div class="search-result">Search unavailable.</div>`; return; }
    searchResults.replaceChildren();
    if (!data.length) {
      const empty = document.createElement("div"); empty.className = "search-result"; empty.textContent = "No users found."; searchResults.append(empty); return;
    }
    data.forEach(person => {
      const button = document.createElement("button");
      button.type = "button"; button.className = "search-result";
      const avatar = document.createElement("span"); avatar.className = "avatar"; avatar.textContent = initials(person.username);
      const label = document.createElement("strong"); label.textContent = "@" + person.username;
      button.append(avatar, label);
      button.addEventListener("click", () => openConversation(person));
      searchResults.append(button);
    });
  }

  async function getOrCreateConversation(otherId) {
    const { data: existing, error: findError } = await supabase.rpc("get_direct_conversation", { other_user: otherId });
    if (findError) throw findError;
    return existing;
  }

  async function openConversation(person) {
    try {
      searchResults.innerHTML = "";
      searchInput.value = "";
      const conversationId = await getOrCreateConversation(person.id);
      activeConversation = conversationId;
      activePartner = person;
      document.getElementById("welcome-panel").classList.add("hidden");
      document.getElementById("active-chat").classList.remove("hidden");
      document.getElementById("chat-username").textContent = "@" + person.username;
      document.getElementById("chat-avatar").textContent = initials(person.username);
      await loadMessages();
      subscribeToMessages();
      [...chatList.querySelectorAll(".chat-list-item")].forEach(el =>
        el.classList.toggle("selected", el.dataset.partner === person.id));
    } catch (error) {
      notify(error.message || "Couldn't open this conversation.");
    }
  }

  async function loadMessages() {
    messagesEl.replaceChildren();
    const { data, error } = await supabase.from("messages")
      .select("id, sender_id, body, created_at")
      .eq("conversation_id", activeConversation).order("created_at", { ascending: true }).limit(300);
    if (error) { notify("Couldn't load messages."); return; }
    data.forEach(renderMessage);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function renderMessage(message) {
    if (messagesEl.querySelector(`[data-message-id="${message.id}"]`)) return;
    const bubble = document.createElement("div");
    bubble.className = "message" + (message.sender_id === user.id ? " mine" : "");
    bubble.dataset.messageId = message.id;
    const body = document.createElement("div"); body.textContent = message.body;
    const meta = document.createElement("span"); meta.className = "message-meta"; meta.textContent = timeLabel(message.created_at);
    bubble.append(body, meta); messagesEl.append(bubble);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function subscribeToMessages() {
    if (messageChannel) supabase.removeChannel(messageChannel);
    messageChannel = supabase.channel("messages-" + activeConversation)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${activeConversation}` },
        payload => renderMessage(payload.new))
      .subscribe();
  }

  document.getElementById("message-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = document.getElementById("message-input");
    const body = input.value.trim();
    if (!body || !activeConversation) return;
    input.disabled = true;
    const { error } = await supabase.from("messages").insert({
      conversation_id: activeConversation, sender_id: user.id, body
    });
    input.disabled = false;
    if (error) { notify("Message didn't send. Check your connection."); return; }
    input.value = "";
    input.focus();
  });

  async function loadChats() {
    const { data: memberships, error } = await supabase.from("conversation_members")
      .select("conversation_id").eq("user_id", user.id);
    if (error) { notify("Couldn't load conversations."); return; }
    chatList.replaceChildren();
    if (!memberships.length) {
      const note = document.createElement("p"); note.className = "muted empty-note"; note.textContent = "Your conversations will show up here."; chatList.append(note); return;
    }
    for (const membership of memberships) {
      const { data: members } = await supabase.from("conversation_members")
        .select("user_id, profiles(id, username)").eq("conversation_id", membership.conversation_id).neq("user_id", user.id);
      const partner = members?.[0]?.profiles;
      if (!partner) continue;
      const button = document.createElement("button");
      button.type = "button"; button.className = "chat-list-item";
      button.dataset.partner = partner.id;
      const avatar = document.createElement("span"); avatar.className = "avatar"; avatar.textContent = initials(partner.username);
      const copy = document.createElement("span"); copy.className = "chat-list-copy";
      const name = document.createElement("strong"); name.textContent = "@" + partner.username;
      const sub = document.createElement("span"); sub.className = "tiny muted"; sub.textContent = "Open conversation";
      copy.append(name, sub); button.append(avatar, copy);
      button.addEventListener("click", () => openConversation(partner));
      chatList.append(button);
    }
  }

  function subscribeToChatList() {
    if (listChannel) supabase.removeChannel(listChannel);
    listChannel = supabase.channel("members-" + user.id)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "conversation_members", filter: `user_id=eq.${user.id}` },
        () => loadChats())
      .subscribe();
  }

  async function init() {
    if (!configured) {
      setAuthMessage("Setup needed: add your Supabase project URL and anon key to config.js.");
      return;
    }
    supabase = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
      user = session.user;
      try { await loadProfile(); showApp(); } catch (error) { setAuthMessage(error.message); }
    }
  }
  init();
})();
