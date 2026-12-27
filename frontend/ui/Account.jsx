import { useEffect, useState } from "preact/hooks";
import { api, endSession } from "../js/api.js";
import { keepOn, pushState, turnOff, turnOn } from "../js/push.js";
import { change, closer, me, openOverlay, ROLE_NAMES, say } from "../js/store.js";
import { Dialog, Form } from "./Dialog.jsx";
import { ErrorText, useRequest } from "./parts.jsx";

const REMINDERS = {
  on: "有新任務、新留言，或任務快到期時，這台裝置會收到提醒。",
  off: "有新任務、新留言，或任務快到期時提醒你，關著網頁也收得到。",
  install: "先在 Safari 按「分享」→「加入主畫面」，再從主畫面打開 CosmoMate，就能開啟提醒。",
  denied: "這個瀏覽器封鎖了通知。請到瀏覽器的網站設定允許 CosmoMate 傳送通知。",
  unsupported: "這個瀏覽器不支援提醒。",
};

function Reminders() {
  const [now, setNow] = useState(null);
  const { busy, error, run } = useRequest();
  const look = async () => setNow(await pushState().catch(() => "unsupported"));
  useEffect(() => {
    look();
  }, []);
  const toggle = async () => {
    await run(now === "on" ? turnOff : turnOn);
    await look();
  };
  return (
    <section class="setting">
      <div>
        <h3>這台裝置的提醒</h3>
        <p class="note">{REMINDERS[now]}</p>
        <ErrorText>{error}</ErrorText>
      </div>
      {(now === "on" || now === "off") && (
        <button type="button" role="switch" class="switch" aria-checked={now === "on"}
          aria-label="這台裝置的提醒" aria-disabled={busy} onClick={toggle} />
      )}
    </section>
  );
}

export const NewPassword = ({ name = "password", label = "新密碼", required = true }) => (
  <label>
    {label}
    <input type="password" name={name} autocomplete="new-password" minLength="8" maxLength="72" required={required} />
    <small class="note">至少 8 個字元</small>
  </label>
);

function PasswordDialog() {
  const save = async ({ current, password, again }) => {
    if (password !== again) throw new Error("兩次輸入的新密碼不同");
    const close = closer();
    await change(() => api("/me/password", { method: "POST", body: { current, new: password } }));
    close();
    say("密碼已更改，其他裝置需要重新登入", true);
    // The server forgot all devices along with the old password, and this one is still signed in.
    keepOn().catch(() => {});
  };
  return (
    <Dialog title="更改密碼" kind="dialog--narrow">
      <Form onSend={save} action="更改密碼">
        <input type="text" name="username" autocomplete="username" value={me().username} hidden readOnly />
        <label>
          目前的密碼
          <input type="password" name="current" autocomplete="current-password" required />
        </label>
        <NewPassword />
        <label>
          再輸入一次新密碼
          <input type="password" name="again" autocomplete="new-password" required />
        </label>
      </Form>
    </Dialog>
  );
}

/** This device is told of nothing more, and then the login ends. The cookie is the server's to take back. */
async function signOut() {
  await turnOff().catch(() => {});
  await api("/auth/logout", { method: "POST" });
  endSession();
}

export function AccountDialog() {
  const { display_name, username, role } = me();
  const { busy, error, run } = useRequest();
  return (
    <Dialog title={display_name} light kind="dialog--narrow">
      <p class="note">
        {ROLE_NAMES[role]}，帳號 {username}
      </p>
      {role !== "Admin" && <Reminders />}
      <ErrorText>{error}</ErrorText>
      <div class="account-actions">
        <button type="button" class="btn btn--quiet" onClick={() => openOverlay((key) => <PasswordDialog key={key} />)}>
          更改密碼
        </button>
        <button type="button" class="btn btn--quiet is-danger" aria-disabled={busy} onClick={() => run(signOut)}>
          登出
        </button>
      </div>
    </Dialog>
  );
}
