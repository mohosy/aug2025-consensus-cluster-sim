const canvas = document.getElementById("cluster");
const ctx = canvas.getContext("2d");
const stateTable = document.getElementById("stateTable");
const logEl = document.getElementById("log");
const tickLabel = document.getElementById("tickLabel");

const NODE_COUNT = 5;
let tick = 0;
let timer = null;

const cluster = {
  nodes: [],
  partitioned: new Set()
};

function rand(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function log(text) {
  logEl.textContent = `[t=${tick}] ${text}\n` + logEl.textContent;
  logEl.textContent = logEl.textContent.slice(0, 7000);
}

function initCluster() {
  cluster.nodes = [];
  cluster.partitioned.clear();
  tick = 0;

  for (let i = 0; i < NODE_COUNT; i += 1) {
    cluster.nodes.push({
      id: i,
      term: 0,
      role: "follower",
      votedFor: null,
      log: [],
      commitIndex: 0,
      electionDeadline: rand(6, 12),
      heartbeatTimer: 0,
      x: canvas.width / 2 + Math.cos((i / NODE_COUNT) * Math.PI * 2) * 180,
      y: canvas.height / 2 + Math.sin((i / NODE_COUNT) * Math.PI * 2) * 180
    });
  }

  render();
  updateStateTable();
  tickLabel.textContent = `Tick: ${tick}`;
  log("Cluster reset");
}

function currentLeader() {
  return cluster.nodes.find((n) => n.role === "leader") || null;
}

function majority() {
  return Math.floor(NODE_COUNT / 2) + 1;
}

function isPartitioned(id) {
  return cluster.partitioned.has(id);
}

function followerTick(node) {
  node.electionDeadline -= 1;
  if (node.electionDeadline <= 0 && !isPartitioned(node.id)) {
    startElection(node);
  }
}

function startElection(candidate) {
  candidate.role = "candidate";
  candidate.term += 1;
  candidate.votedFor = candidate.id;
  candidate.electionDeadline = rand(6, 12);

  let votes = 1;
  for (const node of cluster.nodes) {
    if (node.id === candidate.id) continue;
    if (isPartitioned(node.id) || isPartitioned(candidate.id)) continue;

    if (node.term <= candidate.term && (node.votedFor === null || node.votedFor === candidate.id)) {
      node.term = candidate.term;
      node.votedFor = candidate.id;
      votes += 1;
    }
  }

  if (votes >= majority()) {
    candidate.role = "leader";
    candidate.heartbeatTimer = 0;
    log(`Node ${candidate.id} became LEADER for term ${candidate.term} (${votes} votes)`);
  } else {
    log(`Node ${candidate.id} election failed (${votes} votes)`);
  }
}

function broadcastHeartbeat(leader) {
  for (const node of cluster.nodes) {
    if (node.id === leader.id) continue;
    if (isPartitioned(node.id) || isPartitioned(leader.id)) continue;

    node.term = Math.max(node.term, leader.term);
    node.role = "follower";
    node.votedFor = leader.id;
    node.electionDeadline = rand(6, 12);

    const missing = leader.log.length - node.log.length;
    if (missing > 0) {
      for (let i = 0; i < missing; i += 1) {
        node.log.push(leader.log[node.log.length]);
      }
    }
  }
}

function commitIfMajority(leader) {
  const idx = leader.log.length;
  if (idx === 0) return;

  let replicas = 1;
  for (const node of cluster.nodes) {
    if (node.id === leader.id) continue;
    if (isPartitioned(node.id) || isPartitioned(leader.id)) continue;
    if (node.log.length >= idx) replicas += 1;
  }

  if (replicas >= majority()) {
    leader.commitIndex = idx;
    for (const node of cluster.nodes) {
      if (!isPartitioned(node.id)) {
        node.commitIndex = Math.min(node.log.length, idx);
      }
    }
    log(`Entry #${idx} committed with ${replicas} replicas`);
  }
}

function step() {
  tick += 1;
  tickLabel.textContent = `Tick: ${tick}`;

  let leader = currentLeader();

  for (const node of cluster.nodes) {
    if (node.role === "leader") continue;
    followerTick(node);
  }

  leader = currentLeader();
  if (leader) {
    leader.heartbeatTimer -= 1;
    if (leader.heartbeatTimer <= 0) {
      broadcastHeartbeat(leader);
      leader.heartbeatTimer = 2;
      log(`Leader ${leader.id} heartbeat`);
    }
    commitIfMajority(leader);
  }

  updateStateTable();
  render();
}

function appendClientCommand() {
  const leader = currentLeader();
  if (!leader) {
    log("Client request rejected: no leader");
    return;
  }

  if (isPartitioned(leader.id)) {
    log(`Client request blocked: leader ${leader.id} partitioned`);
    return;
  }

  const cmd = `set x=${rand(10, 999)}`;
  leader.log.push({ term: leader.term, cmd });
  log(`Client append at leader ${leader.id}: ${cmd}`);
  broadcastHeartbeat(leader);
  commitIfMajority(leader);
  updateStateTable();
  render();
}

function toggleLeaderPartition() {
  const leader = currentLeader();
  if (!leader) {
    log("No leader to partition");
    return;
  }

  if (cluster.partitioned.has(leader.id)) {
    cluster.partitioned.delete(leader.id);
    log(`Node ${leader.id} rejoined cluster`);
  } else {
    cluster.partitioned.add(leader.id);
    log(`Node ${leader.id} partitioned`);
  }

  render();
  updateStateTable();
}

function roleColor(role) {
  if (role === "leader") return "#4ff3c2";
  if (role === "candidate") return "#ffd370";
  return "#9fc0e8";
}

function render() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#0f1a2a";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const leader = currentLeader();

  for (const a of cluster.nodes) {
    for (const b of cluster.nodes) {
      if (a.id >= b.id) continue;
      ctx.strokeStyle = cluster.partitioned.has(a.id) || cluster.partitioned.has(b.id) ? "#723f4d" : "#2f4f72";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
  }

  for (const node of cluster.nodes) {
    ctx.beginPath();
    ctx.fillStyle = roleColor(node.role);
    ctx.arc(node.x, node.y, 34, 0, Math.PI * 2);
    ctx.fill();

    if (cluster.partitioned.has(node.id)) {
      ctx.strokeStyle = "#ff6d8b";
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    ctx.fillStyle = "#0b1422";
    ctx.font = "700 14px sans-serif";
    ctx.fillText(`N${node.id}`, node.x - 12, node.y - 6);
    ctx.font = "12px sans-serif";
    ctx.fillText(`t${node.term}`, node.x - 12, node.y + 12);

    if (leader && leader.id === node.id) {
      ctx.fillStyle = "#fff5b6";
      ctx.font = "700 12px sans-serif";
      ctx.fillText("LEADER", node.x - 24, node.y - 44);
    }
  }
}

function updateStateTable() {
  const table = document.createElement("table");
  table.innerHTML = `
    <thead>
      <tr><th>Node</th><th>Role</th><th>Term</th><th>Log Len</th><th>Commit</th><th>Partition</th></tr>
    </thead>
    <tbody></tbody>
  `;

  const tbody = table.querySelector("tbody");
  for (const n of cluster.nodes) {
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${n.id}</td>
      <td>${n.role}</td>
      <td>${n.term}</td>
      <td>${n.log.length}</td>
      <td>${n.commitIndex}</td>
      <td>${cluster.partitioned.has(n.id) ? "yes" : "no"}</td>
    `;
    tbody.appendChild(tr);
  }

  stateTable.textContent = "";
  stateTable.appendChild(table);
}

function play() {
  if (timer) return;
  timer = setInterval(step, 380);
}

function pause() {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}

document.getElementById("step").addEventListener("click", step);
document.getElementById("play").addEventListener("click", play);
document.getElementById("pause").addEventListener("click", pause);
document.getElementById("newCluster").addEventListener("click", initCluster);
document.getElementById("append").addEventListener("click", appendClientCommand);
document.getElementById("partition").addEventListener("click", toggleLeaderPartition);

initCluster();
