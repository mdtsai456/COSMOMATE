import { formatTime } from "./dates.js";
import { escapeHtml } from "./html.js";
import { state } from "./state.js";

function replyForm(comment) {
  return `
    <form class="comment-form" data-parent-id="${comment.comment_id}">
      <textarea name="content" required placeholder="回覆這則留言"></textarea>
      <div class="modal-actions">
        <button type="button" class="dash-ghost small" data-action="cancel-reply">取消</button>
        <button type="submit" class="dash-btn small">送出回覆</button>
      </div>
    </form>`;
}

/** Only top-level comments can be replied to. */
function commentItem(comment, canReply) {
  const replies = comment.replies.map((reply) => commentItem(reply, false)).join("");
  return `
    <li class="comment-item${comment.parent_comment_id ? " is-reply" : ""}">
      <div class="comment-head">
        <span class="task-tag">${comment.author_role}</span>
        <strong>${escapeHtml(comment.author_name)}</strong>
        <small>${formatTime(comment.created_at)}</small>
      </div>
      <p class="comment-body">${escapeHtml(comment.content)}</p>
      ${
        canReply
          ? `<button type="button" class="dash-ghost small" data-action="reply" data-comment-id="${comment.comment_id}">回覆</button>`
          : ""
      }
      ${canReply && state.replyingToId === comment.comment_id ? replyForm(comment) : ""}
      ${replies ? `<ul class="comment-replies">${replies}</ul>` : ""}
    </li>`;
}

/** The open task's comments. Students can read them but not write. */
export function commentPanel() {
  const canWrite = state.user.role !== "Student";
  const thread = state.comments.map((c) => commentItem(c, canWrite)).join("");
  return `
    <div class="task-comments">
      <p class="stat-sub">${
        canWrite
          ? "專家與家長可互相查看與回覆；學生只能閱讀。"
          : "僅供閱讀，無法留言或回覆。"
      }</p>
      ${thread ? `<ul class="comment-thread">${thread}</ul>` : `<p class="empty">尚無留言</p>`}
      ${
        canWrite
          ? `<form class="comment-form">
              <label>新增留言
                <textarea name="content" required placeholder="寫下給對方看的留言"></textarea>
              </label>
              <div class="modal-actions">
                <button type="submit" class="dash-btn small">送出留言</button>
              </div>
            </form>`
          : ""
      }
    </div>`;
}
