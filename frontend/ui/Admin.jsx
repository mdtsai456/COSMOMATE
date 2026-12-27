import { useState } from "preact/hooks";
import { api } from "../js/api.js";
import { caseTitle, change, closer, openOverlay, ROLE_NAMES, say, state } from "../js/store.js";
import { NewPassword } from "./Account.jsx";
import { Dialog, Form } from "./Dialog.jsx";
import { Icon, LongList, Segments, Setting, useRequest, ViewHead } from "./parts.jsx";

/** The roles an account can be given here. An Admin is made on the server itself. */
const GIVEN = ["Student", "Parent", "Expert"];

function NewAccount() {
  const create = async (body) => {
    const close = closer();
    await change(() => api("/admin/users", { method: "POST", body }));
    close();
    say(`已新增 ${body.display_name}`, true);
  };
  return (
    <Dialog title="新增帳號">
      <Form onSend={create} action="新增帳號">
        <label>
          角色
          <select name="role" required>
            {GIVEN.map((role) => (
              <option key={role} value={role}>
                {ROLE_NAMES[role]}
              </option>
            ))}
          </select>
        </label>
        <label>
          姓名
          <input name="display_name" required maxLength="60" autocomplete="off" />
        </label>
        <label>
          帳號
          <input name="username" required maxLength="40" pattern="[A-Za-z0-9._\-]+" autocomplete="off"
            autocapitalize="none" spellcheck={false} title="英文字母、數字、點、連字號與底線" />
          <small class="note">英文與數字。學生要用手錶提醒，請用 student 加三位數字，例如 student010。</small>
        </label>
        <NewPassword label="第一次登入的密碼" />
      </Form>
    </Dialog>
  );
}

function EditAccount({ userId }) {
  const user = state.session.users.find((u) => u.user_id === userId);
  const { busy, error, run } = useRequest();
  const path = `/admin/users/${userId}`;
  const save = async ({ display_name, password }) => {
    const close = closer();
    const body = { display_name, ...(password && { password }) };
    await change(() => api(path, { method: "PATCH", body }));
    close();
    say(password ? `${display_name}的密碼已重設，需要重新登入` : "已儲存", true);
  };
  const toggle = () =>
    run(() => change(() => api(path, { method: "PATCH", body: { is_active: !user.is_active } })));
  return (
    <Dialog title={user.display_name}>
      <p class="note">
        {ROLE_NAMES[user.role]}，帳號 {user.username}
      </p>
      <Form onSend={save} action="儲存">
        <label>
          姓名
          <input name="display_name" required maxLength="60" defaultValue={user.display_name} autocomplete="off" />
        </label>
        <NewPassword label="重設密碼（不改就留空）" required={false} />
      </Form>
      <Setting title="可以登入" isOn={Boolean(user.is_active)} error={error} busy={busy} onToggle={toggle}
        about={user.is_active ? "停用後會立刻登出，紀錄都會保留。" : "已停用，目前無法登入。"} />
    </Dialog>
  );
}

function Account({ user }) {
  const isAdmin = user.role === "Admin";
  const open = () => openOverlay(() => <EditAccount userId={user.user_id} />);
  return (
    <li class={user.is_active ? undefined : "is-off"}>
      <button type="button" disabled={isAdmin} onClick={open}>
        <strong>{user.display_name}</strong>
        <span>{user.username}</span>
        <span class="tag">{ROLE_NAMES[user.role]}</span>
        <small>{isAdmin ? "只能在伺服器上修改" : user.is_active ? "" : "已停用"}</small>
      </button>
    </li>
  );
}

const isOff = (userId) => !state.session.users.find((u) => u.user_id === userId)?.is_active;

/** Gives a case to another expert, as when the one it has leaves. */
function HandOver({ caseId }) {
  const c = state.session.cases.find((one) => one.case_id === caseId);
  const experts = state.session.users.filter(
    (u) => u.role === "Expert" && (u.is_active || u.user_id === c.expert_id)
  );
  const save = async ({ expert_id }) => {
    const id = Number(expert_id);
    const close = closer();
    if (id !== c.expert_id) {
      await change(() => api(`/admin/cases/${caseId}`, { method: "PATCH", body: { expert_id: id } }));
      say(`${caseTitle(c)} 已交給 ${experts.find((u) => u.user_id === id).display_name}`, true);
    }
    close();
  };
  return (
    <Dialog title={caseTitle(c)}>
      <p class="note">
        學生 {c.student_name}，家長 {c.parent_name}
      </p>
      <Form onSend={save} action="儲存">
        <label>
          專家
          <select name="expert_id">
            {experts.map((u) => (
              <option key={u.user_id} value={u.user_id} selected={u.user_id === c.expert_id}>
                {u.display_name}（{u.username}{u.is_active ? "" : "，已停用"}）
              </option>
            ))}
          </select>
          <small class="note">換人之後，任務、留言與紀錄都會保留，由新的專家接手；原本的專家不再看得到。</small>
        </label>
      </Form>
    </Dialog>
  );
}

function Case({ item: c }) {
  return (
    <li>
      <button type="button" onClick={() => openOverlay(() => <HandOver caseId={c.case_id} />)}>
        <strong>{caseTitle(c)}</strong>
        <span>學生 {c.student_name}</span>
        <span>家長 {c.parent_name}</span>
        <span>
          專家 {c.expert_name}
          {isOff(c.expert_id) && <small class="is-late">（已停用）</small>}
        </span>
      </button>
    </li>
  );
}

export function AdminView() {
  const [role, setRole] = useState("");
  const [search, setSearch] = useState("");
  const { users, cases } = state.session;
  const sought = search.trim().toLowerCase();
  const found = users.filter(
    (u) => (!role || u.role === role) && `${u.display_name} ${u.username}`.toLowerCase().includes(sought)
  );
  return (
    <section class="admin">
      <ViewHead title="帳號" about={`共 ${users.length} 個帳號、${cases.length} 個 Case`}>
        <button type="button" class="btn" onClick={() => openOverlay(() => <NewAccount />)}>
          <Icon name="plus" />
          新增帳號
        </button>
      </ViewHead>
      <div class="admin-filter">
        <Segments label="角色" options={[["", "全部"], ...GIVEN.map((name) => [name, ROLE_NAMES[name]])]}
          chosen={role} onChoose={setRole} />
        <input type="search" class="search" placeholder="找姓名或帳號" aria-label="找姓名或帳號" value={search}
          onInput={(e) => setSearch(e.currentTarget.value)} />
      </div>
      {found.length ? (
        <LongList class="rows" items={found} size={50} unit="個">
          {(user) => <Account key={user.user_id} user={user} />}
        </LongList>
      ) : (
        <p class="card empty">沒有符合的帳號</p>
      )}
      <h2>Case</h2>
      {cases.length ? (
        <LongList class="rows" items={cases} size={50} unit="個">
          {(c) => <Case key={c.case_id} item={c} />}
        </LongList>
      ) : (
        <p class="card empty">專家新增 Case 之後，會列在這裡</p>
      )}
    </section>
  );
}
