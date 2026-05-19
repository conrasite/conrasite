import { createClient } from "@supabase/supabase-js";
import { scrypt } from "scrypt-js";

const json = (statusCode, body) => new Response(JSON.stringify(body), {
  status: statusCode,
  headers: {
    "Content-Type": "application/json; charset=utf-8"
  }
});

const cleanText = (value) => String(value || "").replace(/<[^>]*>/g, "").trim();

const toHex = (bytes) => Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (hex) => new Uint8Array(hex.match(/.{2}/g).map((byte) => parseInt(byte, 16)));

const randomHex = (length = 32) => {
  const buffer = new Uint8Array(length / 2);
  crypto.getRandomValues(buffer);
  return toHex(buffer);
};

const deriveKey = async (password, salt) => {
  const passwordBytes = new TextEncoder().encode(password);
  const saltBytes = new TextEncoder().encode(salt);
  const key = await scrypt(passwordBytes, saltBytes, 16384, 8, 1, 64);
  return toHex(key);
};

const hashPassword = async (password, salt = randomHex(32)) => {
  const key = await deriveKey(password, salt);
  return `${salt}:${key}`;
};

const verifyPassword = async (password, stored) => {
  const [salt, hash] = String(stored || "").split(":");
  if (!salt || !hash) return false;
  const testHash = await deriveKey(password, salt);
  return testHash === hash;
};

const formatPolishDateTime = (value) => new Date(value).toLocaleString("pl-PL", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Warsaw"
});

const publicUser = (user) => ({
  id: user.id,
  name: user.name,
  points: Number(user.points || 0),
  role: user.role || "user",
  rank: Number(user.rank || 0),
  isAdmin: Boolean(user.is_admin)
});

const publicQuote = (quote) => ({
  id: quote.id,
  author: quote.author,
  text: quote.text,
  likes: 0,
  dislikes: 0,
  date: formatPolishDateTime(quote.created_at)
});

const publicMessage = (message) => ({
  id: message.id,
  userId: message.user_id,
  userName: message.user_name,
  text: message.text,
  createdAt: formatPolishDateTime(message.created_at)
});

const createDbClient = (env) => createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false }
});

export async function onRequest(context) {
  const { request, env } = context;

  if (request.method !== "POST") {
    return json(405, { success: false, message: "Metoda niedozwolona." });
  }

  const url = new URL(request.url);
  const action = url.searchParams.get("action") || "list_users";

  let body = {};
  try {
    body = await request.json();
  } catch (error) {
    body = {};
  }

  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return json(500, {
      success: false,
      message: "Brakuje zmiennych Pages: SUPABASE_URL i SUPABASE_SERVICE_ROLE_KEY."
    });
  }

  const db = createDbClient(env);

  try {
    if (action === "list_users" || action === "list") {
      const { data, error } = await db
        .from("users")
        .select("id,name,points,role,rank,is_admin")
        .order("points", { ascending: false })
        .order("name", { ascending: true });

      if (error) throw error;
      return json(200, { success: true, users: data.map(publicUser) });
    }

    if (action === "list_quotes") {
      const { data, error } = await db
        .from("quotes")
        .select("id,author,text,created_at")
        .order("created_at", { ascending: false });

      if (error) throw error;

      const quoteIds = (data || []).map((quote) => quote.id).filter(Boolean);
      let voteCounts = [];
      if (quoteIds.length > 0) {
        const { data: counts, error: countsError } = await db
          .from("votes")
          .select("item_id,vote,count")
          .in("item_id", quoteIds)
          .eq("item_type", "quote")
          .group("item_id,vote");
        if (countsError) throw countsError;
        voteCounts = counts || [];
      }

      const countMap = {};
      voteCounts.forEach((row) => {
        const id = Number(row.item_id);
        const vote = Number(row.vote);
        const count = Number(row.count || 0);
        if (!countMap[id]) countMap[id] = { likes: 0, dislikes: 0 };
        if (vote === 1) countMap[id].likes = count;
        if (vote === -1) countMap[id].dislikes = count;
      });

      return json(200, {
        success: true,
        quotes: data.map((quote) => ({
          id: quote.id,
          author: quote.author,
          text: quote.text,
          likes: countMap[quote.id]?.likes || 0,
          dislikes: countMap[quote.id]?.dislikes || 0,
          date: formatPolishDateTime(quote.created_at)
        }))
      });
    }

    if (action === "add_quote") {
      const author = cleanText(body.author);
      const text = cleanText(body.text);

      if (!author || !text) {
        return json(422, { success: false, message: "Podaj autora cytatu i treść." });
      }

      if (author.length > 100 || text.length > 2000) {
        return json(422, {
          success: false,
          message: "Cytat lub podpis jest za długi."
        });
      }

      const { error } = await db
        .from("quotes")
        .insert({ author, text });

      if (error) throw error;
      return json(200, { success: true });
    }

    if (action === "list_messages") {
      const { data, error } = await db
        .from("messages")
        .select("id,user_id,user_name,text,created_at")
        .order("created_at", { ascending: false })
        .limit(60);

      if (error) throw error;
      const messages = (data || []).reverse().map((message) => ({
        id: message.id,
        userId: message.user_id,
        userName: message.user_name,
        text: message.text,
        createdAt: formatPolishDateTime(message.created_at)
      }));
      return json(200, { success: true, messages });
    }

    if (action === "list_votes") {
      const userId = Number(body.userId || 0);
      if (!userId) return json(401, { success: false, message: "Brak userId." });
      const { data, error } = await db.from("votes").select("item_type,item_id,vote").eq("user_id", userId);
      if (error) throw error;
      return json(200, { success: true, votes: data || [] });
    }

    if (action === "add_message") {
      const userId = Number(body.userId || 0);
      const userName = cleanText(body.userName || "Anonim");
      const text = cleanText(body.text);

      if (!userId || !userName || !text) {
        return json(401, { success: false, message: "Tylko zalogowany użytkownik może wysłać wiadomość." });
      }

      if (text.length > 2000) {
        return json(422, { success: false, message: "Wiadomość jest za długa." });
      }

      const { error: insertError } = await db
        .from("messages")
        .insert({ user_id: userId, user_name: userName, text });
      if (insertError) throw insertError;

      const { data: user, error: userError } = await db
        .from("users")
        .select("id,points")
        .eq("id", userId)
        .maybeSingle();
      if (!userError && user) {
        await db
          .from("users")
          .update({ points: Number(user.points || 0) + 2 })
          .eq("id", userId);
      }

      const { data: allMessages, error: allError } = await db
        .from("messages")
        .select("id")
        .order("created_at", { ascending: false });
      if (allError) throw allError;

      if (allMessages && allMessages.length > 60) {
        const toDeleteIds = allMessages.slice(60).map((m) => m.id);
        const { error: purgeError } = await db
          .from("messages")
          .delete()
          .in("id", toDeleteIds);
        if (purgeError) throw purgeError;
      }

      return json(200, { success: true });
    }

    if (action === "login") {
      const name = cleanText(body.name);
      const password = String(body.password || "");

      if (!name || !password) {
        return json(422, { success: false, message: "Podaj nazwę użytkownika i hasło." });
      }

      if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(name)) {
        return json(422, {
          success: false,
          message: "Nazwa użytkownika może mieć 3-24 znaki: litery, cyfry, _, . lub -."
        });
      }

      if (password.length < 4 || password.length > 72) {
        return json(422, { success: false, message: "Hasło musi mieć od 4 do 72 znaków." });
      }

      const { data: existing, error: findError } = await db
        .from("users")
        .select("id,name,password_hash,points,rank,is_admin")
        .eq("name", name)
        .maybeSingle();

      if (findError) throw findError;

      if (!existing) {
        return json(404, { success: false, message: "Nie znaleziono konta o takiej nazwie." });
      }

      if (!await verifyPassword(password, existing.password_hash)) {
        return json(401, { success: false, message: "Nieprawidłowe hasło." });
      }

      return json(200, { success: true, created: false, user: publicUser(existing) });
    }

    if (action === "signup") {
      const name = cleanText(body.name);
      const password = String(body.password || "");
      const adminCode = cleanText(body.adminCode);

      if (!name || !password) {
        return json(422, { success: false, message: "Podaj nazwę użytkownika i hasło." });
      }

      if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(name)) {
        return json(422, {
          success: false,
          message: "Nazwa użytkownika może mieć 3-24 znaki: litery, cyfry, _, . lub -."
        });
      }

      if (password.length < 4 || password.length > 72) {
        return json(422, { success: false, message: "Hasło musi mieć od 4 do 72 znaków." });
      }

      const { data: existing, error: findError } = await db
        .from("users")
        .select("id")
        .eq("name", name)
        .maybeSingle();

      if (findError) throw findError;
      if (existing) {
        return json(409, { success: false, message: "Konto o podanej nazwie już istnieje." });
      }

      const validAdminCode = env.ADMIN_CREATION_CODE && adminCode && adminCode === env.ADMIN_CREATION_CODE;
      if (adminCode && !validAdminCode) {
        return json(403, { success: false, message: "Nieprawidłowy kod administratora." });
      }

      const passwordHash = await hashPassword(password);
      const { data: created, error: createError } = await db
        .from("users")
        .insert({ name, password_hash: passwordHash, points: 0, rank: 0, is_admin: validAdminCode })
        .select("id,name,points,rank,is_admin")
        .single();

      if (createError) throw createError;
      return json(200, { success: true, created: true, user: publicUser(created) });
    }

    if (action === "delete_remark") {
      const adminId = Number(body.adminId || 0);
      const remarkId = Number(body.remarkId || 0);

      if (!adminId || !remarkId) {
        return json(422, { success: false, message: "Brak danych do usunięcia uwagi." });
      }

      const { data: adminUser, error: adminError } = await db
        .from("users")
        .select("is_admin")
        .eq("id", adminId)
        .maybeSingle();

      if (adminError) throw adminError;
      if (!adminUser || !adminUser.is_admin) {
        return json(403, { success: false, message: "Tylko administrator może usuwać uwagi." });
      }

      const { error: deleteError } = await db.from("remarks").delete().eq("id", remarkId);
      if (deleteError) throw deleteError;

      return json(200, { success: true });
    }

    if (action === "delete_quote") {
      const adminId = Number(body.adminId || 0);
      const quoteId = Number(body.quoteId || 0);

      if (!adminId || !quoteId) {
        return json(422, { success: false, message: "Brak danych do usunięcia cytatu." });
      }

      const { data: adminUser, error: adminError } = await db
        .from("users")
        .select("is_admin")
        .eq("id", adminId)
        .maybeSingle();

      if (adminError) throw adminError;
      if (!adminUser || !adminUser.is_admin) {
        return json(403, { success: false, message: "Tylko administrator może usuwać cytaty." });
      }

      const { error: deleteError } = await db.from("quotes").delete().eq("id", quoteId);
      if (deleteError) throw deleteError;

      return json(200, { success: true });
    }

    if (action === "delete_all_remarks") {
      const adminId = Number(body.adminId || 0);
      if (!adminId) {
        return json(422, { success: false, message: "Brak danych administratora." });
      }

      const { data: adminUser, error: adminError } = await db
        .from("users")
        .select("is_admin")
        .eq("id", adminId)
        .maybeSingle();

      if (adminError) throw adminError;
      if (!adminUser || !adminUser.is_admin) {
        return json(403, { success: false, message: "Tylko administrator może usuwać uwagi." });
      }

      const { error: deleteError } = await db.from("remarks").delete();
      if (deleteError) throw deleteError;

      return json(200, { success: true });
    }

    if (action === "add_points") {
      const name = cleanText(body.name);
      const points = Number(body.points || 0);

      if (!name || points < 1 || points > 50) {
        return json(422, { success: false, message: "Nieprawidłowa liczba punktów." });
      }

      const { data: user, error: findError } = await db
        .from("users")
        .select("id,points")
        .eq("name", name)
        .maybeSingle();

      if (findError) throw findError;
      if (!user) {
        return json(404, { success: false, message: "Nie znaleziono zalogowanego konta w bazie." });
      }

      const { error: updateError } = await db
        .from("users")
        .update({ points: Number(user.points || 0) + points })
        .eq("id", user.id);

      if (updateError) throw updateError;
      return json(200, { success: true });
    }

    if (action === "list_remarks") {
      const { data, error } = await db
        .from("remarks")
        .select("id,student_name,text,created_at")
        .order("created_at", { ascending: false });

      if (error) throw error;

      const remarkIds = (data || []).map((remark) => remark.id).filter(Boolean);
      let voteCounts = [];
      if (remarkIds.length > 0) {
        const { data: counts, error: countsError } = await db
          .from("votes")
          .select("item_id,vote,count")
          .in("item_id", remarkIds)
          .eq("item_type", "remark")
          .group("item_id,vote");
        if (countsError) throw countsError;
        voteCounts = counts || [];
      }

      const countMap = {};
      voteCounts.forEach((row) => {
        const id = Number(row.item_id);
        const vote = Number(row.vote);
        const count = Number(row.count || 0);
        if (!countMap[id]) countMap[id] = { likes: 0, dislikes: 0 };
        if (vote === 1) countMap[id].likes = count;
        if (vote === -1) countMap[id].dislikes = count;
      });

      return json(200, {
        success: true,
        remarks: data.map((remark) => ({
          id: remark.id,
          studentName: remark.student_name,
          text: remark.text,
          likes: countMap[remark.id]?.likes || 0,
          dislikes: countMap[remark.id]?.dislikes || 0,
          createdAt: formatPolishDateTime(remark.created_at)
        }))
      });
    }

    if (action === "add_remark") {
      const studentName = cleanText(body.studentName);
      const text = cleanText(body.text);

      if (!studentName || !text) {
        return json(422, { success: false, message: "Uzupełnij treść uwagi i podpis." });
      }

      if (studentName.length > 100 || text.length > 2000) {
        return json(422, { success: false, message: "Uwaga jest za długa. Skróć wpis i spróbuj ponownie." });
      }

      const { error } = await db
        .from("remarks")
        .insert({ student_name: studentName, text });

      if (error) throw error;
      return json(200, { success: true });
    }

    if (action === "like_quote" || action === "dislike_quote" || action === "like_remark" || action === "dislike_remark") {
      const userId = Number(body.userId || 0);
      const quoteId = Number(body.quoteId || 0);
      const remarkId = Number(body.remarkId || 0);

      if (!userId) {
        return json(401, { success: false, message: "Musisz być zalogowany aby głosować." });
      }

      const isQuote = action.includes("quote");
      const isLike = action.startsWith("like");
      const itemTable = isQuote ? "quotes" : "remarks";
      const itemId = isQuote ? quoteId : remarkId;
      if (!itemId) return json(422, { success: false, message: "Brak id przedmiotu głosowania." });

      const { data: item, error: itemError } = await db.from(itemTable).select("id").eq("id", itemId).maybeSingle();
      if (itemError) throw itemError;
      if (!item) return json(404, { success: false, message: "Nie znaleziono przedmiotu głosowania." });

      const { data: existingVote, error: voteError } = await db.from("votes").select("id,vote").eq("user_id", userId).eq("item_type", isQuote ? "quote" : "remark").eq("item_id", itemId).maybeSingle();
      if (voteError) throw voteError;

      const newVote = isLike ? 1 : -1;
      const itemType = isQuote ? "quote" : "remark";

      if (!existingVote) {
        const { error: insErr } = await db.from("votes").insert({ user_id: userId, item_type: itemType, item_id: itemId, vote: newVote });
        if (insErr) throw insErr;
      } else if (existingVote.vote === newVote) {
        const { error: delErr } = await db.from("votes").delete().eq("id", existingVote.id);
        if (delErr) throw delErr;
      } else {
        const { error: updVoteErr } = await db.from("votes").update({ vote: newVote }).eq("id", existingVote.id);
        if (updVoteErr) throw updVoteErr;
      }

      const { data: totals, error: totalsError } = await db
        .from("votes")
        .select("vote,count")
        .eq("item_type", itemType)
        .eq("item_id", itemId)
        .group("vote");
      if (totalsError) throw totalsError;

      const result = { likes: 0, dislikes: 0 };
      (totals || []).forEach((row) => {
        const vote = Number(row.vote);
        const count = Number(row.count || 0);
        if (vote === 1) result.likes = count;
        if (vote === -1) result.dislikes = count;
      });

      return json(200, { success: true, likes: result.likes, dislikes: result.dislikes });
    }

    return json(404, { success: false, message: "Nieznana akcja API." });
  } catch (error) {
    return json(500, { success: false, message: `Błąd bazy: ${error.message}` });
  }
}
