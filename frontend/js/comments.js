import { formatTime } from "./dates.js";
import { escapeHtml } from "./html.js";
import { ROLE_NAMES, state } from "./state.js";

function replyForm(comment) {
  return `
    <form class="form comment-form" data-parent-id="${comment.comment_id}">
      <textarea name="content" rows="2" required maxlength="2000" aria-label="回覆內容" placeholder="回覆這則留言"></textarea>
      <div class="form-actions">
        <button type="button" class="btn btn--quiet btn--small" data-action="cancel-reply">取消</button>
        <button type="submit" class="btn btn--small">送出回覆</button>
      </div>
    </form>`;
}

/** Only top-level comments can be replied to. */
function commentItem(comment, canReply) {
  const replies = comment.replies.map((reply) => commentItem(reply, false)).join("");
  const replying = canReply && state.replyingToId === comment.comment_id;
  return `
    <li class="comment-item">
      <div class="comment-head">
        <span class="tag">${ROLE_NAMES[comment.author_role]}</span>
        <strong>${escapeHtml(comment.author_name)}</strong>
        <small>${formatTime(comment.created_at)}</small>
      </div>
      <p class="comment-body">${escapeHtml(comment.content)}</p>
      ${
        canReply && !replying
          ? `<button type="button" class="btn btn--quiet btn--small" data-action="reply" data-comment-id="${comment.comment_id}">回覆</button>`
          : ""
      }
      ${replying ? replyForm(comment) : ""}
      ${replies ? `<ul class="comment-replies">${replies}</ul>` : ""}
    </li>`;
}

/** The open task's comments. Students can read them but not write. */
export function commentPanel() {
  const canWrite = state.user.role !== "Student";
  const thread = state.comments.map((c) => commentItem(c, canWrite)).join("");
  return `
    <div class="task-comments">
      ${thread ? `<ul class="comment-thread">${thread}</ul>` : `<p class="empty">還沒有留言</p>`}
      ${
        canWrite
          ? `<form class="form comment-form" data-form="comment">
              <label>新增留言
                <textarea name="content" rows="2" required maxlength="2000" placeholder="寫給專家與家長看的留言，學生也讀得到"></textarea>
              </label>
              <div class="form-actions">
                <button type="submit" class="btn btn--small">送出留言</button>
              </div>
            </form>`
          : `<p class="note">留言由專家與家長撰寫，僅供閱讀。</p>`
      }
    </div>`;
}
