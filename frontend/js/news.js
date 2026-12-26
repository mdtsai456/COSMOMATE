/** How a notification reads, in the page and on the lock screen of a phone. */

const several = (n) => (n.task_count > 1 ? `「${n.task_title}」等 ${n.task_count} 個任務` : `「${n.task_title}」`);

const SAY = {
  task_assigned: (n) => ({ title: `${n.actor_name}指派了新任務`, body: several(n) }),
  task_completed: (n) => ({ title: `${n.actor_name}完成了任務`, body: several(n) }),
  task_commented: (n) => ({ title: `${n.actor_name}有新留言`, body: several(n) }),
  task_due: (n) => ({ title: `${n.deadline?.slice(11) ?? "今天"} 截止`, body: several(n) }),
};

export const newsText = (n) => SAY[n.type](n);
