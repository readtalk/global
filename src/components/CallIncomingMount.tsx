"use client";

import AcceptOverlay from "@/components/AcceptOverlay";
import { useWebSocket } from "@/context/WebSocketProvider";

// Mount global buat B (yang ditelpon).
// Baca incomingCall dari WebSocketProvider, klo ada -> tampilin AcceptOverlay.
// Ini pengganti IncomingCallOverlay (P2P lama) yang udah dihapus.
export default function CallIncomingMount() {
  const { incomingCall, clearIncomingCall } = useWebSocket();

  if (!incomingCall) return null;

  return (
    <AcceptOverlay
      isOpen
      onClose={clearIncomingCall}
      callerId={incomingCall.callerId}
      callerName={incomingCall.callerName || incomingCall.callerUsername || "Unknown"}
      callerUsername={incomingCall.callerUsername || incomingCall.callerId}
      callerAvatar={incomingCall.callerAvatar || null}
      roomId={incomingCall.roomId || incomingCall.callId}
      kind={(incomingCall.kind || incomingCall.callType || "audio") as "audio" | "video"}
    />
  );
}
