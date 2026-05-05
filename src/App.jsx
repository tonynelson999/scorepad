import React, { useState, useMemo, useEffect } from "react";

const TOTAL_BOARDS = 34;

const SUITS = [
  { key: "C", symbol: "♣", label: "Clubs", color: "#1a1a1a" },
  { key: "D", symbol: "♦", label: "Diamonds", color: "#c1272d" },
  { key: "H", symbol: "♥", label: "Hearts", color: "#c1272d" },
  { key: "S", symbol: "♠", label: "Spades", color: "#1a1a1a" },
  { key: "NT", symbol: "NT", label: "No Trump", color: "#1a1a1a" },
];

const CARD_SUITS = [
  { key: "S", symbol: "♠", label: "Spades", color: "#1a1a1a" },
  { key: "H", symbol: "♥", label: "Hearts", color: "#c1272d" },
  { key: "D", symbol: "♦", label: "Diamonds", color: "#c1272d" },
  { key: "C", symbol: "♣", label: "Clubs", color: "#1a1a1a" },
];

const RANKS = ["A", "K", "Q", "J", "T", "9", "8", "7", "6", "5", "4", "3", "2"];
const LEVELS = [1, 2, 3, 4, 5, 6, 7];
const SUIT_RANK = { C: 0, D: 1, H: 2, S: 3, NT: 4 };
const SEATS = ["N", "E", "S", "W"];
const SEAT_NAMES = { N: "North", E: "East", S: "South", W: "West" };
const VULN_OPTIONS = [
  { key: "None", label: "None" },
  { key: "NS", label: "N-S" },
  { key: "EW", label: "E-W" },
  { key: "Both", label: "Both" },
];
const LHO = { N: "E", E: "S", S: "W", W: "N" };

function dealerForBoard(n) {
  return SEATS[(n - 1) % 4];
}
function vulnForBoard(n) {
  const cycle = [
    "None", "NS", "EW", "Both",
    "NS", "EW", "Both", "None",
    "EW", "Both", "None", "NS",
    "Both", "None", "NS", "EW",
  ];
  return cycle[(n - 1) % 16];
}

const STORAGE_KEY = "bridge:sessions:v1";

async function loadSessions() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

async function saveSessions(sessions) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
  } catch (e) {
    console.error("Failed to save sessions:", e);
  }
}

function makeId() {
  return `s_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

function getAuctionStatus(auction) {
  if (!auction || auction.length === 0) return "empty";
  let lastNonPassIdx = -1;
  for (let i = auction.length - 1; i >= 0; i--) {
    if (auction[i].type !== "pass") {
      lastNonPassIdx = i;
      break;
    }
  }
  if (lastNonPassIdx === -1) {
    return auction.length >= 4 ? "complete" : "in_progress";
  }
  const callsAfter = auction.length - 1 - lastNonPassIdx;
  return callsAfter >= 3 ? "complete" : "in_progress";
}

function getFinalContract(auction) {
  let lastBid = null;
  for (let i = auction.length - 1; i >= 0; i--) {
    if (auction[i].type === "bid") {
      lastBid = auction[i];
      break;
    }
  }
  if (!lastBid) return { passed: true };
  let doubled = false;
  let redoubled = false;
  for (let i = auction.length - 1; i >= 0; i--) {
    const c = auction[i];
    if (c.type === "bid") break;
    if (c.type === "XX") redoubled = true;
    if (c.type === "X") doubled = true;
  }
  const winningSide = SEATS.indexOf(lastBid.seat) % 2;
  let declarer = lastBid.seat;
  for (const call of auction) {
    if (call.type === "bid" && call.suit === lastBid.suit) {
      const callSide = SEATS.indexOf(call.seat) % 2;
      if (callSide === winningSide) {
        declarer = call.seat;
        break;
      }
    }
  }
  return { ...lastBid, doubled, redoubled, declarer };
}

function computeScore(contract, tricksTaken, vulnerable) {
  const { level, suit, doubled, redoubled } = contract;
  const tricksNeeded = 6 + level;
  const overUnder = tricksTaken - tricksNeeded;

  if (overUnder < 0) {
    const down = -overUnder;
    if (!doubled && !redoubled) {
      return -(down * (vulnerable ? 100 : 50));
    }
    let penalty = 0;
    if (vulnerable) {
      penalty = 200 + Math.max(0, down - 1) * 300;
    } else {
      if (down >= 1) penalty += 100;
      if (down >= 2) penalty += 200;
      if (down >= 3) penalty += 200;
      if (down >= 4) penalty += (down - 3) * 300;
    }
    if (redoubled) penalty *= 2;
    return -penalty;
  }

  const minor = suit === "C" || suit === "D";
  const major = suit === "H" || suit === "S";

  let trickScore;
  if (minor) trickScore = level * 20;
  else if (major) trickScore = level * 30;
  else trickScore = 40 + (level - 1) * 30;
  if (doubled) trickScore *= 2;
  if (redoubled) trickScore *= 4;

  let gameBonus;
  if (trickScore >= 100) gameBonus = vulnerable ? 500 : 300;
  else gameBonus = 50;

  let slamBonus = 0;
  if (level === 6) slamBonus = vulnerable ? 750 : 500;
  if (level === 7) slamBonus = vulnerable ? 1500 : 1000;

  let insult = 0;
  if (redoubled) insult = 100;
  else if (doubled) insult = 50;

  let overtrickScore = 0;
  if (overUnder > 0) {
    if (redoubled) overtrickScore = overUnder * (vulnerable ? 400 : 200);
    else if (doubled) overtrickScore = overUnder * (vulnerable ? 200 : 100);
    else overtrickScore = overUnder * (minor ? 20 : 30);
  }

  return trickScore + gameBonus + slamBonus + insult + overtrickScore;
}

export default function BridgeApp() {
  const [view, setView] = useState("sessions");
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [activeBoard, setActiveBoard] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadSessions().then((data) => {
      setSessions(data);
      setLoading(false);
    });
  }, []);

  const persist = async (next) => {
    setSessions(next);
    await saveSessions(next);
  };

  const createSession = async ({ name, date, notes }) => {
    const newSession = {
      id: makeId(),
      name: name || "Untitled Session",
      date: date || todayISO(),
      notes: notes || "",
      createdAt: Date.now(),
      boards: {},
    };
    const next = [newSession, ...sessions];
    await persist(next);
    setActiveSessionId(newSession.id);
    setView("index");
  };

  const updateSessionMeta = async (sessionId, partial) => {
    const next = sessions.map((s) => (s.id === sessionId ? { ...s, ...partial } : s));
    await persist(next);
  };

  const deleteSession = async (sessionId) => {
    const next = sessions.filter((s) => s.id !== sessionId);
    await persist(next);
    if (activeSessionId === sessionId) {
      setActiveSessionId(null);
      setView("sessions");
    }
  };

  const updateBoard = async (boardNum, partial) => {
    const next = sessions.map((s) => {
      if (s.id !== activeSessionId) return s;
      const existing = s.boards[boardNum] || {};
      return {
        ...s,
        boards: { ...s.boards, [boardNum]: { ...existing, ...partial } },
      };
    });
    await persist(next);
  };

  const openSession = (sessionId) => {
    setActiveSessionId(sessionId);
    setView("index");
  };

  const openBoard = (n) => {
    setActiveBoard(n);
    setView("board");
  };

  const backToIndex = () => {
    setView("index");
    setActiveBoard(null);
  };

  const backToSessions = () => {
    setView("sessions");
    setActiveSessionId(null);
    setActiveBoard(null);
  };

  if (loading) {
    return (
      <div style={pageBg}>
        <div style={{ textAlign: "center", paddingTop: 100, color: "#a89968" }}>
          Loading…
        </div>
      </div>
    );
  }

  if (view === "sessions") {
    return (
      <SessionsScreen
        sessions={sessions}
        onOpen={openSession}
        onCreate={createSession}
        onDelete={deleteSession}
      />
    );
  }

  const activeSession = sessions.find((s) => s.id === activeSessionId);
  if (!activeSession) {
    setView("sessions");
    return null;
  }

  if (view === "index") {
    return (
      <BoardIndex
        session={activeSession}
        onOpenBoard={openBoard}
        onBackToSessions={backToSessions}
        onUpdateMeta={(partial) => updateSessionMeta(activeSession.id, partial)}
      />
    );
  }

  return (
    <BoardScreen
      session={activeSession}
      boardNum={activeBoard}
      board={activeSession.boards[activeBoard] || {}}
      onUpdate={(partial) => updateBoard(activeBoard, partial)}
      onBack={backToIndex}
      totalBoards={TOTAL_BOARDS}
      onNavigate={openBoard}
    />
  );
}

function SessionsScreen({ sessions, onOpen, onCreate, onDelete }) {
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);

  const sortedSessions = useMemo(() => {
    return [...sessions].sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  }, [sessions]);

  return (
    <div style={pageBg}>
      <div style={{ maxWidth: 760, margin: "0 auto", padding: "32px 16px" }}>
        <header style={{ textAlign: "center", marginBottom: 28 }}>
          <div style={eyebrowStyle}>Duplicate Bridge</div>
          <h1 style={titleStyle}>
            Scorepad
            <span
              style={{
                fontSize: 20,
                verticalAlign: "super",
                marginLeft: 4,
                color: "#a89968",
                fontStyle: "normal",
              }}
            >
              ©
            </span>
          </h1>
          <div style={{ width: 80, height: 1, background: "#a89968", margin: "14px auto 0" }} />
        </header>

        {creating ? (
          <NewSessionForm
            onSave={(data) => {
              onCreate(data);
              setCreating(false);
            }}
            onCancel={() => setCreating(false)}
          />
        ) : (
          <button
            onClick={() => setCreating(true)}
            style={{
              ...actionButton,
              width: "100%",
              padding: "16px",
              background: "#a89968",
              color: "#fff",
              borderColor: "transparent",
              fontSize: 16,
              marginBottom: 24,
              justifyContent: "center",
            }}
          >
            <span style={{ fontSize: 20, lineHeight: 1, marginRight: 4 }}>+</span> New Session
          </button>
        )}

        {sortedSessions.length === 0 && !creating && (
          <div
            style={{
              textAlign: "center",
              padding: "60px 20px",
              color: "#8a7c52",
              fontSize: 18,
              fontStyle: "italic",
            }}
          >
            No saved sessions yet. Tap <strong style={{ fontStyle: "normal" }}>New Session</strong> to begin.
          </div>
        )}

        {sortedSessions.length > 0 && (
          <>
            <div style={{ ...labelStyle, marginBottom: 10 }}>Saved Sessions</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {sortedSessions.map((session) => (
                <SessionCard
                  key={session.id}
                  session={session}
                  onOpen={() => onOpen(session.id)}
                  onDelete={() => setConfirmDelete(session.id)}
                  isDeleting={confirmDelete === session.id}
                  onCancelDelete={() => setConfirmDelete(null)}
                  onConfirmDelete={() => {
                    onDelete(session.id);
                    setConfirmDelete(null);
                  }}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function NewSessionForm({ onSave, onCancel }) {
  const [name, setName] = useState("");
  const [date, setDate] = useState(todayISO());
  const [notes, setNotes] = useState("");

  const submit = () => {
    onSave({ name: name.trim() || "Untitled Session", date, notes: notes.trim() });
  };

  return (
    <div
      style={{
        background: "#fff",
        border: "1px solid #c8b890",
        borderRadius: 6,
        padding: 20,
        marginBottom: 24,
        boxShadow: "0 2px 8px rgba(0,0,0,0.06)",
      }}
    >
      <div style={{ ...eyebrowStyle, marginBottom: 16, textAlign: "center" }}>New Session</div>

      <div style={{ marginBottom: 14 }}>
        <label style={labelStyle}>Name</label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Tuesday Club, Regional Pairs"
          autoFocus
          style={inputStyle}
        />
      </div>

      <div style={{ marginBottom: 14 }}>
        <label style={labelStyle}>Date</label>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          style={inputStyle}
        />
      </div>

      <div style={{ marginBottom: 18 }}>
        <label style={labelStyle}>Notes (optional)</label>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Location, partners, any other context"
          rows={3}
          style={{
            ...inputStyle,
            resize: "vertical",
            fontFamily: "Georgia, serif",
            minHeight: 60,
          }}
        />
      </div>

      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button onClick={onCancel} style={actionButton}>
          Cancel
        </button>
        <button
          onClick={submit}
          style={{
            ...actionButton,
            background: "#a89968",
            color: "#fff",
            borderColor: "transparent",
          }}
        >
          <span style={{ fontSize: 18, lineHeight: 1 }}>✓</span> Create
        </button>
      </div>
    </div>
  );
}

function SessionCard({ session, onOpen, onDelete, isDeleting, onCancelDelete, onConfirmDelete }) {
  const stats = useMemo(() => {
    let complete = 0;
    let inProgress = 0;
    for (let i = 1; i <= TOTAL_BOARDS; i++) {
      const auction = session.boards[i]?.auction || [];
      const status = getAuctionStatus(auction);
      if (status === "complete") complete++;
      else if (status === "in_progress") inProgress++;
    }
    return { complete, inProgress };
  }, [session]);

  const totalNS = useMemo(() => {
    let total = 0;
    for (let i = 1; i <= TOTAL_BOARDS; i++) {
      const board = session.boards[i];
      if (!board?.auction || !board?.result) continue;
      const auction = board.auction;
      if (getAuctionStatus(auction) !== "complete") continue;
      const contract = getFinalContract(auction);
      if (contract.passed) continue;
      if (board.result.tricksTaken == null) continue;
      const vuln = vulnForBoard(i);
      const declarerVuln =
        vuln === "Both" ||
        (vuln === "NS" && (contract.declarer === "N" || contract.declarer === "S")) ||
        (vuln === "EW" && (contract.declarer === "E" || contract.declarer === "W"));
      const score = computeScore(contract, board.result.tricksTaken, declarerVuln);
      const declarerIsNS = contract.declarer === "N" || contract.declarer === "S";
      total += declarerIsNS ? score : -score;
    }
    return total;
  }, [session]);

  if (isDeleting) {
    return (
      <div
        style={{
          background: "#fff5f0",
          border: "1px solid #c1272d",
          borderRadius: 4,
          padding: "14px 18px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <div style={{ fontSize: 16, color: "#2a2418" }}>
          Delete <strong>{session.name}</strong>? This cannot be undone.
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={onCancelDelete} style={{ ...actionButton, padding: "6px 12px", fontSize: 14 }}>
            Cancel
          </button>
          <button
            onClick={onConfirmDelete}
            style={{
              ...actionButton,
              padding: "6px 12px",
              fontSize: 14,
              background: "#c1272d",
              color: "#fff",
              borderColor: "transparent",
            }}
          >
            Delete
          </button>
        </div>
      </div>
    );
  }

  const totalDone = stats.complete;
  const hasProgress = stats.complete > 0 || stats.inProgress > 0;

  return (
    <div
      style={{
        background: "#fff",
        border: "1px solid #c8b890",
        borderRadius: 4,
        boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
        display: "flex",
        alignItems: "stretch",
        overflow: "hidden",
      }}
    >
      <button
        onClick={onOpen}
        style={{
          flex: 1,
          padding: "14px 18px",
          background: "transparent",
          border: "none",
          textAlign: "left",
          cursor: "pointer",
          fontFamily: "Georgia, serif",
          color: "#2a2418",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 8 }}>
          <div
            style={{
              fontSize: 22,
              fontWeight: 600,
              fontFamily: "'Playfair Display', Georgia, serif",
              fontStyle: "italic",
            }}
          >
            {session.name}
          </div>
          <div style={{ fontSize: 14, color: "#8a7c52", letterSpacing: "0.05em", whiteSpace: "nowrap" }}>
            {formatDate(session.date)}
          </div>
        </div>

        {session.notes && (
          <div style={{ fontSize: 15, color: "#6b6256", marginTop: 4, fontStyle: "italic" }}>
            {session.notes.length > 80 ? session.notes.slice(0, 80) + "…" : session.notes}
          </div>
        )}

        <div
          style={{
            display: "flex",
            gap: 14,
            marginTop: 8,
            fontSize: 14,
            color: "#6b6256",
            alignItems: "center",
          }}
        >
          <span>
            <span style={{ color: "#3a6b4e", fontWeight: 700 }}>{totalDone}</span> / {TOTAL_BOARDS} recorded
          </span>
          {stats.inProgress > 0 && (
            <span>
              <span style={{ color: "#a89968", fontWeight: 700 }}>{stats.inProgress}</span> in progress
            </span>
          )}
          {hasProgress && totalNS !== 0 && (
            <span style={{ marginLeft: "auto" }}>
              N-S{" "}
              <span
                style={{
                  fontWeight: 700,
                  color: totalNS >= 0 ? "#2a5a3a" : "#a82424",
                  fontFamily: "'Playfair Display', Georgia, serif",
                }}
              >
                {totalNS > 0 ? `+${totalNS}` : totalNS}
              </span>
            </span>
          )}
        </div>
      </button>

      <button
        onClick={onDelete}
        title="Delete session"
        style={{
          width: 44,
          background: "transparent",
          border: "none",
          borderLeft: "1px solid #e8dfc4",
          cursor: "pointer",
          color: "#a89968",
          fontSize: 22,
          fontFamily: "Georgia, serif",
        }}
      >
        ×
      </button>
    </div>
  );
}

function BoardIndex({ session, onOpenBoard, onBackToSessions, onUpdateMeta }) {
  const [editingMeta, setEditingMeta] = useState(false);

  const stats = useMemo(() => {
    let complete = 0;
    let inProgress = 0;
    for (let i = 1; i <= TOTAL_BOARDS; i++) {
      const auction = session.boards[i]?.auction || [];
      const status = getAuctionStatus(auction);
      if (status === "complete") complete++;
      else if (status === "in_progress") inProgress++;
    }
    return {
      complete,
      inProgress,
      remaining: TOTAL_BOARDS - complete - inProgress,
    };
  }, [session]);

  return (
    <div style={pageBg}>
      <div style={{ maxWidth: 920, margin: "0 auto", padding: "24px 16px" }}>
        <div style={{ marginBottom: 20 }}>
          <button onClick={onBackToSessions} style={navButton}>
            <span style={{ fontSize: 18, lineHeight: 1, marginRight: 2 }}>‹</span> All Sessions
          </button>
        </div>

        <header style={{ textAlign: "center", marginBottom: 24 }}>
          <div style={eyebrowStyle}>{formatDate(session.date)}</div>
          <h1 style={{ ...titleStyle, fontSize: 45 }}>{session.name}</h1>
          {session.notes && !editingMeta && (
            <div
              style={{
                fontSize: 16,
                color: "#6b6256",
                fontStyle: "italic",
                marginTop: 8,
                maxWidth: 480,
                margin: "8px auto 0",
              }}
            >
              {session.notes}
            </div>
          )}
          <div style={{ marginTop: 10 }}>
            <button
              onClick={() => setEditingMeta(!editingMeta)}
              style={{
                background: "transparent",
                border: "none",
                color: "#a89968",
                fontSize: 14,
                letterSpacing: "0.2em",
                textTransform: "uppercase",
                cursor: "pointer",
                fontFamily: "Georgia, serif",
              }}
            >
              {editingMeta ? "Done" : "Edit Details"}
            </button>
          </div>
          <div style={{ width: 60, height: 1, background: "#a89968", margin: "12px auto 0" }} />
        </header>

        {editingMeta && (
          <SessionMetaEditor session={session} onSave={onUpdateMeta} onClose={() => setEditingMeta(false)} />
        )}

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, 1fr)",
            gap: 12,
            marginBottom: 28,
          }}
        >
          <StatTile label="Recorded" value={stats.complete} accent="#3a6b4e" />
          <StatTile label="In Progress" value={stats.inProgress} accent="#a89968" />
          <StatTile label="Remaining" value={stats.remaining} accent="#d4c89c" />
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))",
            gap: 10,
          }}
        >
          {Array.from({ length: TOTAL_BOARDS }, (_, i) => i + 1).map((n) => {
            const auction = session.boards[n]?.auction || [];
            const status = getAuctionStatus(auction);
            return (
              <BoardCard
                key={n}
                num={n}
                board={session.boards[n] || {}}
                status={status}
                onClick={() => onOpenBoard(n)}
              />
            );
          })}
        </div>

        <div
          style={{
            marginTop: 32,
            textAlign: "center",
            fontSize: 12,
            letterSpacing: "0.3em",
            textTransform: "uppercase",
            color: "#a89968",
          }}
        >
          {TOTAL_BOARDS} Boards · Saved automatically
        </div>
      </div>
    </div>
  );
}

function SessionMetaEditor({ session, onSave, onClose }) {
  const [name, setName] = useState(session.name);
  const [date, setDate] = useState(session.date);
  const [notes, setNotes] = useState(session.notes || "");

  const save = () => {
    onSave({ name: name.trim() || "Untitled Session", date, notes: notes.trim() });
    onClose();
  };

  return (
    <div
      style={{
        background: "#fff",
        border: "1px solid #c8b890",
        borderRadius: 6,
        padding: 20,
        marginBottom: 24,
        boxShadow: "0 2px 8px rgba(0,0,0,0.06)",
      }}
    >
      <div style={{ marginBottom: 14 }}>
        <label style={labelStyle}>Name</label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          style={inputStyle}
        />
      </div>
      <div style={{ marginBottom: 14 }}>
        <label style={labelStyle}>Date</label>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          style={inputStyle}
        />
      </div>
      <div style={{ marginBottom: 18 }}>
        <label style={labelStyle}>Notes</label>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          style={{
            ...inputStyle,
            resize: "vertical",
            fontFamily: "Georgia, serif",
            minHeight: 60,
          }}
        />
      </div>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button onClick={onClose} style={actionButton}>
          Cancel
        </button>
        <button
          onClick={save}
          style={{
            ...actionButton,
            background: "#a89968",
            color: "#fff",
            borderColor: "transparent",
          }}
        >
          <span style={{ fontSize: 18, lineHeight: 1 }}>✓</span> Save
        </button>
      </div>
    </div>
  );
}

function StatTile({ label, value, accent }) {
  return (
    <div
      style={{
        background: "#fff",
        border: "1px solid #c8b890",
        borderRadius: 4,
        padding: "16px 18px",
        position: "relative",
        overflow: "hidden",
        boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
      }}
    >
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          bottom: 0,
          width: 3,
          background: accent,
        }}
      />
      <div
        style={{
          fontSize: 12,
          letterSpacing: "0.3em",
          textTransform: "uppercase",
          color: "#8a7c52",
          marginBottom: 4,
        }}
      >
        {label}
      </div>
      <div style={{ fontSize: 35, fontWeight: 400, fontFamily: "'Playfair Display', Georgia, serif", color: "#2a2418" }}>
        {value}
      </div>
    </div>
  );
}

function BoardCard({ num, board, status, onClick }) {
  const auction = board.auction || [];
  const dealer = dealerForBoard(num);
  const vuln = vulnForBoard(num);
  const contract = status === "complete" ? getFinalContract(auction) : null;
  const lead = board.lead;
  const result = board.result;

  let score = null;
  if (contract && !contract.passed && result?.tricksTaken != null) {
    const declarerVuln =
      vuln === "Both" ||
      (vuln === "NS" && (contract.declarer === "N" || contract.declarer === "S")) ||
      (vuln === "EW" && (contract.declarer === "E" || contract.declarer === "W"));
    score = computeScore(contract, result.tricksTaken, declarerVuln);
  }

  const statusSymbol =
    status === "complete" ? "●" : status === "in_progress" ? "◐" : "○";
  const statusColor =
    status === "complete" ? "#3a6b4e" : status === "in_progress" ? "#a89968" : "#d4c89c";

  const nsVuln = vuln === "Both" || vuln === "NS";
  const ewVuln = vuln === "Both" || vuln === "EW";

  return (
    <button
      onClick={onClick}
      style={{
        background:
          status === "complete"
            ? "linear-gradient(180deg, #fff 0%, #faf3e2 100%)"
            : status === "in_progress"
            ? "#fffaf0"
            : "#f9f4e4",
        color: "#2a2418",
        border: `1px solid ${status === "complete" ? "#a89968" : "#d4c89c"}`,
        borderRadius: 4,
        padding: "12px 10px 10px",
        cursor: "pointer",
        textAlign: "left",
        fontFamily: "Georgia, serif",
        position: "relative",
        minHeight: 110,
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        transition: "transform 0.12s ease, box-shadow 0.12s ease",
        boxShadow: status === "complete" ? "0 2px 8px rgba(0,0,0,0.12)" : "0 1px 3px rgba(0,0,0,0.06)",
      }}
    >
      {nsVuln && (
        <>
          <div style={{ ...vulnStripe, top: 0, left: "30%", right: "30%" }} />
          <div style={{ ...vulnStripe, bottom: 0, left: "30%", right: "30%" }} />
        </>
      )}
      {ewVuln && (
        <>
          <div style={{ ...vulnStripe, left: 0, top: "30%", bottom: "30%", width: 3, height: "auto" }} />
          <div style={{ ...vulnStripe, right: 0, top: "30%", bottom: "30%", width: 3, height: "auto" }} />
        </>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <div
            style={{
              fontSize: 11,
              letterSpacing: "0.25em",
              textTransform: "uppercase",
              color: "#8a7c52",
            }}
          >
            Board
          </div>
          <div
            style={{
              fontSize: 35,
              fontWeight: 400,
              fontFamily: "'Playfair Display', Georgia, serif",
              lineHeight: 1,
              marginTop: 2,
            }}
          >
            {num}
          </div>
        </div>
        <span style={{ fontSize: 20, color: statusColor, lineHeight: 1 }}>
          {statusSymbol}
        </span>
      </div>

      <div style={{ marginTop: 8 }}>
        <div
          style={{
            fontSize: 12,
            letterSpacing: "0.2em",
            textTransform: "uppercase",
            color: "#6b6256",
            marginBottom: 4,
          }}
        >
          Dlr {dealer} · {vuln === "None" ? "—" : vuln}
        </div>
        {contract && !contract.passed && (
          <>
            <div style={{ fontSize: 20, fontWeight: 600 }}>
              {contract.level}
              <span style={{ color: SUITS.find((s) => s.key === contract.suit).color, marginLeft: 1 }}>
                {SUITS.find((s) => s.key === contract.suit).symbol}
              </span>
              {contract.redoubled && <span style={{ color: "#1f5fa8" }}> XX</span>}
              {contract.doubled && !contract.redoubled && (
                <span style={{ color: "#c1272d" }}> X</span>
              )}
              <span style={{ fontSize: 14, color: "#6b6256", fontStyle: "italic", marginLeft: 4 }}>
                by {contract.declarer}
              </span>
              {lead && (
                <span style={{ fontSize: 14, color: "#6b6256", marginLeft: 6 }}>
                  · led{" "}
                  <span style={{ color: CARD_SUITS.find((s) => s.key === lead.suit).color, fontWeight: 600 }}>
                    {CARD_SUITS.find((s) => s.key === lead.suit).symbol}
                  </span>
                  {lead.rank}
                </span>
              )}
            </div>
            {score != null && (
              <div
                style={{
                  marginTop: 4,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  fontSize: 15,
                }}
              >
                <span style={{ color: "#6b6256" }}>
                  {(() => {
                    const delta = result.tricksTaken - (6 + contract.level);
                    if (delta === 0) return "Made";
                    if (delta > 0) return `+${delta}`;
                    return `${delta}`;
                  })()}
                </span>
                <span
                  style={{
                    fontWeight: 700,
                    color: score >= 0 ? "#2a5a3a" : "#a82424",
                    fontFamily: "'Playfair Display', Georgia, serif",
                  }}
                >
                  {score > 0 ? `+${score}` : score}
                </span>
              </div>
            )}
          </>
        )}
        {contract && contract.passed && (
          <div style={{ fontSize: 16, fontStyle: "italic", color: "#6b6256" }}>Passed Out</div>
        )}
        {!contract && status === "in_progress" && (
          <div style={{ fontSize: 14, color: "#8a7c52", fontStyle: "italic" }}>
            {auction.length} {auction.length === 1 ? "call" : "calls"}…
          </div>
        )}
        {status === "empty" && (
          <div
            style={{
              fontSize: 12,
              letterSpacing: "0.2em",
              textTransform: "uppercase",
              color: "#b8a878",
            }}
          >
            Not started
          </div>
        )}
      </div>
    </button>
  );
}

const vulnStripe = {
  position: "absolute",
  height: 3,
  background: "#c1272d",
  opacity: 0.85,
};

function BoardScreen({ session, boardNum, board, onUpdate, onBack, totalBoards, onNavigate }) {
  const auction = board.auction || [];
  const lead = board.lead || null;

  const dealer = dealerForBoard(boardNum);
  const vulnerability = vulnForBoard(boardNum);
  const [selectedLevel, setSelectedLevel] = useState(null);

  const currentSeatIndex = (SEATS.indexOf(dealer) + auction.length) % 4;
  const currentSeat = SEATS[currentSeatIndex];

  const lastContract = useMemo(() => {
    for (let i = auction.length - 1; i >= 0; i--) {
      if (auction[i].type === "bid") return auction[i];
    }
    return null;
  }, [auction]);

  const lastNonPass = useMemo(() => {
    for (let i = auction.length - 1; i >= 0; i--) {
      if (auction[i].type !== "pass") return { call: auction[i], index: i };
    }
    return null;
  }, [auction]);

  const auctionComplete = useMemo(() => getAuctionStatus(auction) === "complete", [auction]);

  const isBidLegal = (level, suit) => {
    if (auctionComplete) return false;
    if (!lastContract) return true;
    if (level > lastContract.level) return true;
    if (level === lastContract.level && SUIT_RANK[suit] > SUIT_RANK[lastContract.suit]) return true;
    return false;
  };

  const canDouble = useMemo(() => {
    if (auctionComplete || !lastNonPass) return false;
    if (lastNonPass.call.type !== "bid") return false;
    const lastSeatParity = SEATS.indexOf(lastNonPass.call.seat) % 2;
    const currentSeatParity = currentSeatIndex % 2;
    return lastSeatParity !== currentSeatParity;
  }, [lastNonPass, currentSeatIndex, auctionComplete]);

  const canRedouble = useMemo(() => {
    if (auctionComplete || !lastNonPass) return false;
    if (lastNonPass.call.type !== "X") return false;
    const lastSeatParity = SEATS.indexOf(lastNonPass.call.seat) % 2;
    const currentSeatParity = currentSeatIndex % 2;
    return lastSeatParity !== currentSeatParity;
  }, [lastNonPass, currentSeatIndex, auctionComplete]);

  const makeCall = (call) => {
    onUpdate({ auction: [...auction, { ...call, seat: currentSeat }] });
    setSelectedLevel(null);
  };

  const handleBid = (level, suit) => { if (isBidLegal(level, suit)) makeCall({ type: "bid", level, suit }); };
  const handlePass = () => { if (!auctionComplete) makeCall({ type: "pass" }); };
  const handleDouble = () => { if (canDouble) makeCall({ type: "X" }); };
  const handleRedouble = () => { if (canRedouble) makeCall({ type: "XX" }); };

  const undo = () => {
    onUpdate({ auction: auction.slice(0, -1) });
    setSelectedLevel(null);
  };

  const reset = () => {
    onUpdate({ auction: [], lead: null, result: null });
    setSelectedLevel(null);
  };

  const finalContract = useMemo(() => (auctionComplete ? getFinalContract(auction) : null), [auctionComplete, auction]);
  const leaderSeat = finalContract && !finalContract.passed ? LHO[finalContract.declarer] : null;

  const auctionRows = useMemo(() => {
    const rows = [];
    const dealerIdx = SEATS.indexOf(dealer);
    const padded = [];
    for (let i = 0; i < dealerIdx; i++) padded.push(null);
    auction.forEach((c) => padded.push(c));
    for (let i = 0; i < padded.length; i += 4) {
      rows.push(padded.slice(i, i + 4));
    }
    if (rows.length === 0) rows.push([null, null, null, null]);
    while (rows[rows.length - 1].length < 4) rows[rows.length - 1].push(null);
    return rows;
  }, [auction, dealer]);

  const seatIsVulnerable = (seat) => {
    if (vulnerability === "Both") return true;
    if (vulnerability === "NS" && (seat === "N" || seat === "S")) return true;
    if (vulnerability === "EW" && (seat === "E" || seat === "W")) return true;
    return false;
  };

  const renderCallChip = (call) => {
    if (!call) return <span style={{ opacity: 0.25 }}>—</span>;
    if (call.type === "pass") return <span style={{ fontStyle: "italic", color: "#6b6256" }}>Pass</span>;
    if (call.type === "X") return <span style={{ color: "#c1272d", fontWeight: 700 }}>Dbl</span>;
    if (call.type === "XX") return <span style={{ color: "#1f5fa8", fontWeight: 700 }}>Rdbl</span>;
    const suit = SUITS.find((s) => s.key === call.suit);
    return (
      <span style={{ fontWeight: 600 }}>
        {call.level}
        <span style={{ color: suit.color, marginLeft: 1 }}>{suit.symbol}</span>
      </span>
    );
  };

  const goToBoard = (delta) => {
    const next = boardNum + delta;
    if (next >= 1 && next <= totalBoards) onNavigate(next);
  };

  return (
    <div style={pageBg}>
      <div style={{ maxWidth: 920, margin: "0 auto", padding: "24px 16px" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: 20,
            flexWrap: "wrap",
            gap: 8,
          }}
        >
          <button onClick={onBack} style={navButton}>
            <span style={{ fontSize: 18, lineHeight: 1, marginRight: 2 }}>‹</span> {session.name}
          </button>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              onClick={() => goToBoard(-1)}
              disabled={boardNum <= 1}
              style={{
                ...navButton,
                opacity: boardNum <= 1 ? 0.3 : 1,
                cursor: boardNum <= 1 ? "not-allowed" : "pointer",
              }}
            >
              ← Prev
            </button>
            <button
              onClick={() => goToBoard(1)}
              disabled={boardNum >= totalBoards}
              style={{
                ...navButton,
                opacity: boardNum >= totalBoards ? 0.3 : 1,
                cursor: boardNum >= totalBoards ? "not-allowed" : "pointer",
              }}
            >
              Next →
            </button>
          </div>
        </div>

        <header style={{ textAlign: "center", marginBottom: 24 }}>
          <div style={eyebrowStyle}>Auction Record</div>
          <div
            style={{
              fontFamily: "'Playfair Display', Georgia, serif",
              fontSize: 110,
              fontWeight: 400,
              lineHeight: 1,
              letterSpacing: "0.02em",
              marginTop: 4,
              color: "#2a2418",
            }}
          >
            <span style={{ fontSize: 35, color: "#8a7c52", fontStyle: "italic", marginRight: 10, verticalAlign: "middle" }}>
              Board
            </span>
            {boardNum}
          </div>
          <div style={{ width: 60, height: 1, background: "#a89968", margin: "16px auto 0" }} />
        </header>

        <div
          style={{
            background: "#fff",
            border: "1px solid #c8b890",
            borderRadius: 4,
            padding: "14px 20px",
            marginBottom: 20,
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 16,
            alignItems: "center",
            boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
          }}
        >
          <div>
            <div style={labelStyle}>Dealer</div>
            <div style={{ fontSize: 22, fontWeight: 600, color: "#2a2418" }}>{SEAT_NAMES[dealer]}</div>
          </div>
          <div>
            <div style={labelStyle}>Vulnerability</div>
            <div style={{ fontSize: 22, fontWeight: 600, color: vulnerability === "None" ? "#2a2418" : "#c1272d" }}>
              {VULN_OPTIONS.find((v) => v.key === vulnerability).label}
            </div>
          </div>
        </div>

        <div
          style={{
            background: "linear-gradient(180deg, #f5ecd9 0%, #ebe0c5 100%)",
            color: "#2a2418",
            borderRadius: 6,
            padding: "22px 28px",
            marginBottom: 22,
            boxShadow: "0 2px 8px rgba(0,0,0,0.08), inset 0 1px 0 rgba(255,255,255,0.5)",
            border: "1px solid #a89968",
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(4, 1fr)",
              borderBottom: "2px solid #2a2418",
              paddingBottom: 8,
              marginBottom: 8,
            }}
          >
            {SEATS.map((s) => (
              <div
                key={s}
                style={{
                  textAlign: "center",
                  fontSize: 15,
                  letterSpacing: "0.3em",
                  textTransform: "uppercase",
                  fontWeight: 700,
                  color: seatIsVulnerable(s) ? "#c1272d" : "#2a2418",
                }}
              >
                {SEAT_NAMES[s]}
                {seatIsVulnerable(s) && <span style={{ fontSize: 11, marginLeft: 4 }}>●</span>}
              </div>
            ))}
          </div>

          {auctionRows.map((row, rowIdx) => (
            <div
              key={rowIdx}
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(4, 1fr)",
                borderBottom: rowIdx < auctionRows.length - 1 ? "1px dotted #c8b890" : "none",
              }}
            >
              {row.map((call, cellIdx) => {
                const seatForCell = SEATS[cellIdx];
                const isCurrentTurn =
                  !auctionComplete &&
                  !call &&
                  rowIdx === auctionRows.length - 1 &&
                  seatForCell === currentSeat &&
                  row.findIndex((c) => c === null) === cellIdx;
                return (
                  <div
                    key={cellIdx}
                    style={{
                      textAlign: "center",
                      padding: "10px 4px",
                      fontSize: 22,
                      minHeight: 24,
                      background: isCurrentTurn ? "rgba(193, 39, 45, 0.08)" : "transparent",
                      position: "relative",
                    }}
                  >
                    {renderCallChip(call)}
                    {isCurrentTurn && (
                      <div
                        style={{
                          position: "absolute",
                          bottom: 2,
                          left: "50%",
                          transform: "translateX(-50%)",
                          width: 4,
                          height: 4,
                          borderRadius: "50%",
                          background: "#c1272d",
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        {!auctionComplete && (
          <div
            style={{
              textAlign: "center",
              marginBottom: 16,
              fontSize: 18,
              color: "#8a7c52",
              letterSpacing: "0.15em",
              textTransform: "uppercase",
            }}
          >
            <span style={{ color: "#2a2418", fontWeight: 700 }}>{SEAT_NAMES[currentSeat]}</span> to bid
          </div>
        )}

        {auctionComplete && finalContract && (
          <div
            style={{
              background: "linear-gradient(180deg, #fff 0%, #faf3e2 100%)",
              border: "1px solid #a89968",
              borderRadius: 4,
              padding: "20px 24px",
              marginBottom: 16,
              textAlign: "center",
              boxShadow: "0 2px 8px rgba(0,0,0,0.08)",
            }}
          >
            <div style={eyebrowStyle}>Final Contract</div>
            {finalContract.passed ? (
              <div style={{ fontSize: 35, fontStyle: "italic", marginTop: 8, color: "#2a2418" }}>Passed Out</div>
            ) : (
              <div style={{ fontSize: 40, fontWeight: 600, marginTop: 8, color: "#2a2418" }}>
                {finalContract.level}
                <span style={{ color: SUITS.find((s) => s.key === finalContract.suit).color, margin: "0 4px" }}>
                  {SUITS.find((s) => s.key === finalContract.suit).symbol}
                </span>
                {finalContract.redoubled && <span style={{ color: "#1f5fa8" }}> XX</span>}
                {finalContract.doubled && !finalContract.redoubled && (
                  <span style={{ color: "#c1272d" }}> X</span>
                )}
                <span style={{ fontSize: 20, color: "#8a7c52", marginLeft: 12, fontStyle: "italic" }}>
                  by {SEAT_NAMES[finalContract.declarer]}
                </span>
              </div>
            )}
          </div>
        )}

        {auctionComplete && finalContract && !finalContract.passed && (
          <OpeningLeadSection
            leaderSeat={leaderSeat}
            lead={lead}
            onSetLead={(newLead) => onUpdate({ lead: newLead })}
          />
        )}

        {auctionComplete && finalContract && !finalContract.passed && (
          <ResultSection
            contract={finalContract}
            vulnerable={seatIsVulnerable(finalContract.declarer)}
            result={board.result}
            onSetResult={(r) => onUpdate({ result: r })}
          />
        )}

        {!auctionComplete && (
          <div
            style={{
              background: "#fff",
              border: "1px solid #c8b890",
              borderRadius: 6,
              padding: 20,
              marginBottom: 16,
              boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
            }}
          >
            <div style={{ marginBottom: 12 }}>
              <div style={labelStyle}>Level</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 6 }}>
                {LEVELS.map((lvl) => {
                  const anyLegal = SUITS.some((s) => isBidLegal(lvl, s.key));
                  const selected = selectedLevel === lvl;
                  return (
                    <button
                      key={lvl}
                      onClick={() => setSelectedLevel(selected ? null : lvl)}
                      disabled={!anyLegal}
                      style={{
                        ...padButton,
                        background: selected ? "#a89968" : "#faf3e2",
                        color: selected ? "#fff" : !anyLegal ? "#c8b890" : "#2a2418",
                        cursor: anyLegal ? "pointer" : "not-allowed",
                        fontSize: 28,
                        fontWeight: selected ? 700 : 400,
                        border: `1px solid ${selected ? "transparent" : "#d4c89c"}`,
                      }}
                    >
                      {lvl}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ marginBottom: 16 }}>
              <div style={labelStyle}>Strain</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 6 }}>
                {SUITS.map((s) => {
                  const legal = selectedLevel && isBidLegal(selectedLevel, s.key);
                  const disabled = !selectedLevel || !legal;
                  return (
                    <button
                      key={s.key}
                      onClick={() => selectedLevel && handleBid(selectedLevel, s.key)}
                      disabled={disabled}
                      style={{
                        ...padButton,
                        background: disabled ? "#f5efe0" : "#fff",
                        color: disabled ? "#d4c89c" : s.color,
                        cursor: disabled ? "not-allowed" : "pointer",
                        fontSize: s.key === "NT" ? 22 : 30,
                        fontWeight: 700,
                        border: `1px solid ${disabled ? "#e8dfc4" : "#a89968"}`,
                      }}
                    >
                      {s.symbol}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
              <button
                onClick={handlePass}
                style={{
                  ...padButton,
                  background: "#faf3e2",
                  color: "#2a2418",
                  fontSize: 18,
                  letterSpacing: "0.2em",
                  textTransform: "uppercase",
                  fontFamily: "Georgia, serif",
                  fontStyle: "italic",
                  border: "1px solid #d4c89c",
                }}
              >
                Pass
              </button>
              <button
                onClick={handleDouble}
                disabled={!canDouble}
                style={{
                  ...padButton,
                  background: canDouble ? "#c1272d" : "#f5efe0",
                  color: canDouble ? "#fff" : "#d4c89c",
                  cursor: canDouble ? "pointer" : "not-allowed",
                  fontSize: 18,
                  letterSpacing: "0.2em",
                  textTransform: "uppercase",
                  fontWeight: 700,
                  border: `1px solid ${canDouble ? "transparent" : "#e8dfc4"}`,
                }}
              >
                Double
              </button>
              <button
                onClick={handleRedouble}
                disabled={!canRedouble}
                style={{
                  ...padButton,
                  background: canRedouble ? "#1f5fa8" : "#f5efe0",
                  color: canRedouble ? "#fff" : "#d4c89c",
                  cursor: canRedouble ? "pointer" : "not-allowed",
                  fontSize: 18,
                  letterSpacing: "0.2em",
                  textTransform: "uppercase",
                  fontWeight: 700,
                  border: `1px solid ${canRedouble ? "transparent" : "#e8dfc4"}`,
                }}
              >
                Redouble
              </button>
            </div>
          </div>
        )}

        <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
          <button
            onClick={undo}
            disabled={auction.length === 0}
            style={{
              ...actionButton,
              opacity: auction.length === 0 ? 0.4 : 1,
              cursor: auction.length === 0 ? "not-allowed" : "pointer",
            }}
          >
            <span style={{ fontSize: 18, lineHeight: 1 }}>↶</span> Undo
          </button>
          <button
            onClick={reset}
            disabled={auction.length === 0}
            style={{
              ...actionButton,
              opacity: auction.length === 0 ? 0.4 : 1,
              cursor: auction.length === 0 ? "not-allowed" : "pointer",
            }}
          >
            <span style={{ fontSize: 18, lineHeight: 1 }}>↻</span> Reset Board
          </button>
          {auctionComplete && boardNum < totalBoards && (
            <button
              onClick={() => goToBoard(1)}
              style={{
                ...actionButton,
                background: "#a89968",
                color: "#fff",
                borderColor: "transparent",
              }}
            >
              <span style={{ fontSize: 18, lineHeight: 1 }}>✓</span> Next Board
            </button>
          )}
        </div>

        <div
          style={{
            marginTop: 24,
            textAlign: "center",
            fontSize: 12,
            letterSpacing: "0.3em",
            textTransform: "uppercase",
            color: "#a89968",
          }}
        >
          Saved automatically · {auction.length} {auction.length === 1 ? "call" : "calls"}
        </div>
      </div>
    </div>
  );
}

function OpeningLeadSection({ leaderSeat, lead, onSetLead }) {
  return (
    <div
      style={{
        background: "#fff",
        border: "1px solid #c8b890",
        borderRadius: 6,
        padding: 20,
        marginBottom: 16,
        boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
      }}
    >
      <div style={{ textAlign: "center", marginBottom: 14 }}>
        <div style={eyebrowStyle}>Opening Lead</div>
        <div style={{ fontSize: 16, color: "#8a7c52", marginTop: 2 }}>
          <span style={{ color: "#2a2418", fontWeight: 700 }}>{SEAT_NAMES[leaderSeat]}</span> leads
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {CARD_SUITS.map((s) => (
          <div key={s.key} style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 28,
                textAlign: "center",
                fontSize: 28,
                color: s.color,
                fontWeight: 700,
              }}
            >
              {s.symbol}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(13, 1fr)", gap: 3, flex: 1 }}>
              {RANKS.map((r) => {
                const isLed = lead && lead.suit === s.key && lead.rank === r;
                return (
                  <button
                    key={r}
                    onClick={() => onSetLead({ suit: s.key, rank: r })}
                    style={{
                      padding: "8px 0",
                      border: `1.5px solid ${isLed ? "#c1272d" : "#d4c89c"}`,
                      borderRadius: 4,
                      background: isLed ? "linear-gradient(180deg, #fff8e8 0%, #faf3e2 100%)" : "#fefcf6",
                      color: s.color,
                      fontSize: 18,
                      fontFamily: "Georgia, serif",
                      fontWeight: 700,
                      cursor: "pointer",
                      boxShadow: isLed
                        ? "0 0 0 3px rgba(193, 39, 45, 0.2), 0 1px 3px rgba(0,0,0,0.1)"
                        : "0 1px 2px rgba(0,0,0,0.05)",
                      transition: "all 0.12s ease",
                    }}
                  >
                    {r}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {lead && (
        <div
          style={{
            marginTop: 16,
            paddingTop: 14,
            borderTop: "1px dotted #c8b890",
            textAlign: "center",
          }}
        >
          <div style={{ ...eyebrowStyle, marginBottom: 4 }}>Lead</div>
          <div style={{ fontSize: 30, fontWeight: 600, color: "#2a2418" }}>
            <span style={{ color: CARD_SUITS.find((s) => s.key === lead.suit).color }}>
              {CARD_SUITS.find((s) => s.key === lead.suit).symbol}
            </span>
            {lead.rank}
          </div>
        </div>
      )}
    </div>
  );
}

function ResultSection({ contract, vulnerable, result, onSetResult }) {
  const tricksNeeded = 6 + contract.level;
  const minOver = -tricksNeeded;
  const maxOver = 13 - tricksNeeded;

  const tricksTaken = result?.tricksTaken;
  const score = useMemo(() => {
    if (tricksTaken == null) return null;
    return computeScore(contract, tricksTaken, vulnerable);
  }, [contract, tricksTaken, vulnerable]);

  const setTricks = (t) => onSetResult({ tricksTaken: t });

  const overUnder = tricksTaken != null ? tricksTaken - tricksNeeded : null;

  const overtrickOptions = [];
  for (let i = 0; i <= maxOver; i++) overtrickOptions.push(i);
  const undertrickOptions = [];
  for (let i = 1; i <= -minOver; i++) undertrickOptions.push(-i);

  const labelFor = (delta) => {
    if (delta === 0) return "=";
    if (delta > 0) return `+${delta}`;
    return `${delta}`;
  };

  return (
    <div
      style={{
        background: "#fff",
        border: "1px solid #c8b890",
        borderRadius: 6,
        padding: 20,
        marginBottom: 16,
        boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
      }}
    >
      <div style={{ textAlign: "center", marginBottom: 14 }}>
        <div style={eyebrowStyle}>Result</div>
        <div style={{ fontSize: 16, color: "#8a7c52", marginTop: 2 }}>
          Needs <span style={{ color: "#2a2418", fontWeight: 700 }}>{tricksNeeded}</span> tricks
          {vulnerable && <span style={{ color: "#c1272d", marginLeft: 8 }}>· vulnerable</span>}
        </div>
      </div>

      <div style={{ marginBottom: 10 }}>
        <div style={{ ...labelStyle, fontSize: 11 }}>Made</div>
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${overtrickOptions.length}, 1fr)`, gap: 4 }}>
          {overtrickOptions.map((delta) => {
            const t = tricksNeeded + delta;
            const selected = tricksTaken === t;
            return (
              <button
                key={delta}
                onClick={() => setTricks(t)}
                style={{
                  padding: "10px 4px",
                  border: `1px solid ${selected ? "transparent" : "#d4c89c"}`,
                  borderRadius: 4,
                  background: selected ? "#3a6b4e" : "#faf3e2",
                  color: selected ? "#fff" : "#2a2418",
                  fontSize: 18,
                  fontFamily: "Georgia, serif",
                  fontWeight: selected ? 700 : 400,
                  cursor: "pointer",
                  transition: "all 0.12s ease",
                  boxShadow: selected ? "0 0 0 2px rgba(58, 107, 78, 0.25)" : "none",
                }}
              >
                {labelFor(delta)}
              </button>
            );
          })}
        </div>
      </div>

      {undertrickOptions.length > 0 && (
        <div>
          <div style={{ ...labelStyle, fontSize: 11 }}>Down</div>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(undertrickOptions.length, 13)}, 1fr)`, gap: 4 }}>
            {undertrickOptions.map((delta) => {
              const t = tricksNeeded + delta;
              const selected = tricksTaken === t;
              return (
                <button
                  key={delta}
                  onClick={() => setTricks(t)}
                  style={{
                    padding: "10px 4px",
                    border: `1px solid ${selected ? "transparent" : "#d4c89c"}`,
                    borderRadius: 4,
                    background: selected ? "#c1272d" : "#faf3e2",
                    color: selected ? "#fff" : "#2a2418",
                    fontSize: 18,
                    fontFamily: "Georgia, serif",
                    fontWeight: selected ? 700 : 400,
                    cursor: "pointer",
                    transition: "all 0.12s ease",
                    boxShadow: selected ? "0 0 0 2px rgba(193, 39, 45, 0.25)" : "none",
                  }}
                >
                  {labelFor(delta)}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {score != null && (
        <div
          style={{
            marginTop: 18,
            paddingTop: 16,
            borderTop: "1px dotted #c8b890",
            display: "grid",
            gridTemplateColumns: "1fr 1fr 1fr",
            gap: 12,
            alignItems: "center",
          }}
        >
          <div style={{ textAlign: "center" }}>
            <div style={{ ...eyebrowStyle, marginBottom: 4, fontSize: 11 }}>Tricks</div>
            <div style={{ fontSize: 28, fontWeight: 600, color: "#2a2418" }}>{tricksTaken}</div>
          </div>
          <div style={{ textAlign: "center" }}>
            <div style={{ ...eyebrowStyle, marginBottom: 4, fontSize: 11 }}>Result</div>
            <div style={{ fontSize: 28, fontWeight: 600, color: overUnder >= 0 ? "#2a5a3a" : "#a82424" }}>
              {labelFor(overUnder)}
            </div>
          </div>
          <div style={{ textAlign: "center" }}>
            <div style={{ ...eyebrowStyle, marginBottom: 4, fontSize: 11 }}>
              {score >= 0 ? "N-S / E-W Score" : "Penalty"}
            </div>
            <div
              style={{
                fontSize: 35,
                fontWeight: 700,
                fontFamily: "'Playfair Display', Georgia, serif",
                color: score >= 0 ? "#2a5a3a" : "#a82424",
              }}
            >
              {score > 0 ? `+${score}` : score}
            </div>
            <div
              style={{
                fontSize: 12,
                color: "#8a7c52",
                letterSpacing: "0.15em",
                textTransform: "uppercase",
                marginTop: 2,
              }}
            >
              for {declarerSide(contract.declarer)}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function declarerSide(seat) {
  return seat === "N" || seat === "S" ? "N-S" : "E-W";
}

const pageBg = {
  minHeight: "100vh",
  background: "linear-gradient(180deg, #fefcf6 0%, #f5ecd9 100%)",
  fontFamily: "Georgia, 'Times New Roman', serif",
  color: "#2a2418",
};

const eyebrowStyle = {
  fontSize: 14,
  letterSpacing: "0.4em",
  textTransform: "uppercase",
  color: "#8a7c52",
  marginBottom: 6,
};

const titleStyle = {
  fontSize: 50,
  margin: 0,
  fontWeight: 400,
  letterSpacing: "0.05em",
  fontFamily: "'Playfair Display', Georgia, serif",
  fontStyle: "italic",
  color: "#2a2418",
};

const labelStyle = {
  display: "block",
  fontSize: 12,
  letterSpacing: "0.3em",
  textTransform: "uppercase",
  color: "#8a7c52",
  marginBottom: 6,
  fontFamily: "Georgia, serif",
};

const inputStyle = {
  width: "100%",
  padding: "12px 14px",
  fontSize: 17,
  fontFamily: "Georgia, serif",
  background: "#fefcf6",
  border: "1px solid #d4c89c",
  borderRadius: 3,
  color: "#2a2418",
  outline: "none",
  boxSizing: "border-box",
};

const padButton = {
  padding: "14px 8px",
  border: "1px solid rgba(168, 153, 104, 0.3)",
  borderRadius: 4,
  fontFamily: "Georgia, serif",
  transition: "all 0.12s ease",
  outline: "none",
};

const actionButton = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  padding: "10px 18px",
  background: "#fff",
  border: "1px solid #c8b890",
  borderRadius: 3,
  color: "#2a2418",
  fontSize: 15,
  letterSpacing: "0.2em",
  textTransform: "uppercase",
  fontFamily: "Georgia, serif",
  cursor: "pointer",
  transition: "all 0.15s ease",
};

const navButton = {
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
  padding: "8px 14px",
  background: "#fff",
  border: "1px solid #c8b890",
  borderRadius: 3,
  color: "#2a2418",
  fontSize: 14,
  letterSpacing: "0.2em",
  textTransform: "uppercase",
  fontFamily: "Georgia, serif",
  cursor: "pointer",
  transition: "all 0.15s ease",
};
