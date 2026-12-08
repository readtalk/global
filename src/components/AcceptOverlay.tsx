//
"use client";

import { useState } from "react";
import { Phone, PhoneDisconnect } from "@phosphor-icons/react/dist/ssr";
import MirrorOverlay from "@/components/MirrorOverlay";

type AcceptOverlayProps = {
  isOpen: boolean;
  onClose: () => void;
  // Data A (yang nelpon) dari CALL_INCOMING.
  callerId?: string;
  callerName?: string;
  callerUsername?: string;
  callerAvatar?: string | null;
  // Room yang sama: /call/@B. B masuk ke room ini pas Accept.
  roomId?: string | null;
  kind?: "audio" | "video";
};

// AcceptOverlay — file baru, bukan IncomingCallOverlay P2P.
// Tugasnya cuma 1: B terima / tolak panggilan dari A.
// B Accept -> kirim CALL_ACCEPTED + CALL_JOIN ke /call/@B yang sama,
// terus buka MirrorOverlay sebagai yang ditelpon (callee).
// B Decline -> kirim CALL_DECLINED, tutup.
export default function AcceptOverlay({
  isOpen,
  onClose,
  callerId,
  callerName,
  callerUsername,
  callerAvatar,
  roomId,
  kind = "video",
}: AcceptOverlayProps) {
  const [accepted, setAccepted] = useState(false);

  const sendWs = (payload: any) => {
    try {
      const session = localStorage.getItem("session");
      if (!session) return;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${proto}//${window.location.host}/ws?token=${session}`);
      ws.onopen = () => {
        ws.send(JSON.stringify(payload));
        // Kasih jeda dikit biar pesan kekirim, baru tutup.
        setTimeout(() => {
          try { ws.close(); } catch {}
        }, 200);
      };
    } catch {}
  };

  const handleAccept = () => {
    // Penyesuaian: B Accept. Kasih tau A + join room yang sama.
    if (callerId && roomId) {
      sendWs({ type: "CALL_ACCEPTED", toUserId: callerId, roomId, kind });
    }
    setAccepted(true);
  };

  const handleDecline = () => {
    if (callerId && roomId) {
      sendWs({ type: "CALL_DECLINED", toUserId: callerId, roomId, kind });
    }
    setAccepted(false);
    onClose();
  };

  const handleCloseOverlay = () => {
    setAccepted(false);
    onClose();
  };

  if (!isOpen) return null;

  // Sesudah Accept: B masuk ke MirrorOverlay yang sama, sebagai callee.
  // roomId-nya sama: /call/@B. receiverId-nya A (callerId).
  // isCallee=true: biar MirrorOverlay gak kirim CALL_INCOMING lagi ke A.
  if (accepted && roomId && callerId) {
    return (
      <MirrorOverlay
        isOpen
        onClose={handleCloseOverlay}
        name={callerName}
        username={callerUsername}
        receiverId={callerId}
        avatar={callerAvatar}
        type={kind}
        roomId={roomId}
        isCallee
      />
    );
  }

  // Sebelum Accept: UI incoming doank. Belum masuk ruangan, belum nyalain kamera.
  return (
    <div className="fixed z-[9999] inset-0 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center px-6">
      {callerAvatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={callerAvatar}
          alt={callerName || "Caller"}
          className="w-28 h-28 md:w-32 md:h-32 rounded-full object-cover border border-white/20 shadow-2xl"
        />
      ) : (
        <div className="w-28 h-28 md:w-32 md:h-32 rounded-full bg-zinc-800 flex items-center justify-center text-white text-4xl font-bold border border-white/20 shadow-2xl">
          {(callerName || "M")?.charAt(0)?.toUpperCase()}
        </div>
      )}
      <p className="text-white font-bold text-xl mt-5 text-center leading-tight">{callerName || "Someone"}</p>
      {callerUsername && <p className="text-white/60 text-sm mt-1">@{callerUsername}</p>}
      <p className="text-white/70 text-sm mt-2">
        {kind === "audio" ? "Incoming audio call..." : "Incoming video call..."}
      </p>
      {roomId && <p className="text-white/40 text-xs mt-1">{roomId}</p>}

      <div className="flex items-center gap-6 mt-8">
        <button
          onClick={handleDecline}
          className="w-16 h-16 rounded-full bg-red-500 text-white flex items-center justify-center active:scale-95 shadow-lg"
          aria-label="Decline call"
        >
          <PhoneDisconnect size={28} weight="fill" />
        </button>
        <button
          onClick={handleAccept}
          className="w-16 h-16 rounded-full bg-green-500 text-white flex items-center justify-center active:scale-95 shadow-lg"
          aria-label="Accept call"
        >
          <Phone size={28} weight="fill" />
        </button>
      </div>
    </div>
  );
}
