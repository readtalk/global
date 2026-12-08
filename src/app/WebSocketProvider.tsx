//
"use client";

import { useEffect, useRef, createContext, useContext, useState, useCallback } from "react";

type Message = { id: string; chat_id: string; user_id: string; content: string; assets: string; created_at: number; };
// Penyesuaian: format baru dari auth.ts. roomId = /call/@B. callId dipertahanin sebagai alias roomId biar gak jebolin pemakaian lama.
type IncomingCallData = { callId: string; roomId: string; callerId: string; callerName?: string; callerUsername?: string; callerAvatar?: string | null; chatId: string; callType: "audio" | "video"; kind: "audio" | "video" };
type CallSignal = { callId: string; roomId: string; type: "CALL_ACCEPTED" | "CALL_ENDED" | "CALL_DECLINED" | "CALL_CANCELLED" | "CALL_MISSED"; at: number } | null;
// Penyesuaian: ganti SDP P2P (CALL_OFFER/ANSWER/ICE) jadi CALL_ROOM_STATE (SFU).
type CallRoomState = { roomId: string; members: Array<{ userId: string; sessionId?: string | null; trackName?: string | null; kind?: string | null; joined?: boolean }>; at: number } | null;

type WebSocketContextType = {
  onlineUsers: string[];
  isWsReady: boolean;
  lastMessage: { chatId: string; message: Message } | null;
  incomingCall: IncomingCallData | null;
  clearIncomingCall: () => void;
  callSignal: CallSignal;
  clearCallSignal: () => void;
  // Penyesuaian: roomState-nya Meets, versi /call/@B.
  callRoomState: CallRoomState;
  clearCallRoomState: () => void;
  sendCallSignal: (data: any) => void;
};

const WebSocketContext = createContext<WebSocketContextType>({
  onlineUsers: [],
  isWsReady: false,
  lastMessage: null,
  incomingCall: null,
  clearIncomingCall: () => {},
  callSignal: null,
  clearCallSignal: () => {},
  callRoomState: null,
  clearCallRoomState: () => {},
  sendCallSignal: () => {},
});

export const useWebSocket = () => useContext(WebSocketContext);

export default function WebSocketProvider({ children }: { children: React.ReactNode }) {
  const [onlineUsers, setOnlineUsers] = useState<string[]>([]);
  const [isWsReady, setIsWsReady] = useState(false);
  const [lastMessage, setLastMessage] = useState<{ chatId: string; message: Message } | null>(null);
  const [incomingCall, setIncomingCall] = useState<IncomingCallData | null>(null);
  const [callSignal, setCallSignal] = useState<CallSignal>(null);
  const [callRoomState, setCallRoomState] = useState<CallRoomState>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const endedAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastEndedRef = useRef<string>("");

  const playEndedSound = useCallback((callId: string) => {
    const key = callId || "call";
    if (lastEndedRef.current === key) return;
    lastEndedRef.current = key;
    setTimeout(() => {
      if (lastEndedRef.current === key) lastEndedRef.current = "";
    }, 2000);
    if (!endedAudioRef.current) {
      endedAudioRef.current = new Audio('/sound/incoming-missed-call-ended.mp3');
      endedAudioRef.current.preload = 'auto';
    }
    endedAudioRef.current.currentTime = 0;
    endedAudioRef.current.play().catch(() => {});
    if (navigator.vibrate) navigator.vibrate(200);
  }, []);

  const clearIncomingCall = useCallback(() => setIncomingCall(null), []);
  const clearCallSignal = useCallback(() => setCallSignal(null), []);
  const clearCallRoomState = useCallback(() => setCallRoomState(null), []);

  // Penyesuaian: kirim langsung CALL_INCOMING / CALL_ACCEPTED / CALL_JOIN / CALL_LEAVE, dll.
  // BEFORE-nya dibungkus { type: "SIGNAL", signalType } — itu sisa P2P, dibuang.
  // auth.ts sekarang baca data.type langsung.
  const sendCallSignal = useCallback((data: any) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ ...data, roomId: data.roomId || data.callId || undefined, callId: data.callId || data.roomId || undefined }));
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    const connect = () => {
      const session = localStorage.getItem("session");
      if (!session) return;
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) return;

      let currentUserId = "";
      try {
        const payload = JSON.parse(atob(session.split(".")[1]));
        currentUserId = payload.properties?.id || payload.sub;
      } catch {}

      setIsWsReady(false);

      const fetchOnlineUsers = async () => {
        try {
          const res = await fetch("https://auth.readtalk.workers.dev/users/online");
          const data = (await res.json()) as { success: boolean; onlineUsers: string[] };
          if (data.success && isMounted) {
            setOnlineUsers(prev => {
              const merged = new Set([...prev, ...data.onlineUsers, currentUserId]);
              return Array.from(merged).filter(Boolean);
            });
          }
        } catch {}
      };

      const wsUrl = `wss://auth.readtalk.workers.dev/ws?token=${session}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = async () => {
        if (!isMounted) return;
        setOnlineUsers((prev) => prev.includes(currentUserId) ? prev : [...prev, currentUserId]);
        await fetchOnlineUsers();
        if (isMounted) setIsWsReady(true);
      };

      ws.onmessage = (event) => {
        if (!isMounted) return;
        try {
          const data = JSON.parse(event.data);

          if (data.type === "USER_CONNECTED") {
            setOnlineUsers((prev) => prev.includes(data.userId) ? prev : [...prev, data.userId]);
          } else if (data.type === "USER_DISCONNECTED") {
            setOnlineUsers((prev) => prev.filter(id => id !== data.userId));
          } else if (data.type === "NEW_MESSAGE") {
            setLastMessage({ chatId: data.chatId, message: data.message });
            if (data.message.user_id !== currentUserId) {
              const audio = new Audio('/sound/incoming-chat-effect.mp3');
              audio.play().catch(() => {});
              if (navigator.vibrate) navigator.vibrate(200);
            }
          } else if (data.type === "CALL_INCOMING") {
            // Penyesuaian: format baru auth.ts: { roomId, fromUserId, toUserId, kind }
            // Format lama: { callId, callerId, chatId, callType } — tetep dibaca biar gak jebol.
            const callerId = data.fromUserId || data.callerId || data.fromId || "";
            const roomId = data.roomId || data.callId || (callerId ? `/call/@${data.callerUsername || callerId}` : "");
            if (callerId && callerId !== currentUserId) {
              const kind = data.kind || data.callType || "audio";
              setIncomingCall({
                callId: roomId,
                roomId,
                callerId,
                callerName: data.callerName || data.fromName || undefined,
                callerUsername: data.callerUsername || data.fromUsername || undefined,
                callerAvatar: data.callerAvatar || data.fromAvatar || null,
                chatId: data.chatId || "",
                callType: kind,
                kind,
              });
            }
          } else if (data.type === "CALL_ROOM_STATE") {
            // Penyesuaian: roomState-nya Meets, versi /call/@B. Dipake MirrorOverlay buat pull track lawan.
            setCallRoomState({ roomId: data.roomId || data.callId || "", members: data.members || [], at: Date.now() });
          } else if (data.type === "CALL_ACCEPTED" || data.type === "CALL_ENDED" || data.type === "CALL_DECLINED" || data.type === "CALL_CANCELLED" || data.type === "CALL_MISSED") {
            // Penyesuaian: langsung, tanpa bungkus SIGNAL. CALL_OFFER/ANSWER/ICE dibuang (P2P).
            const roomId = data.roomId || data.callId || "";
            if (roomId) playEndedSound(roomId);
            setCallSignal({ callId: roomId, roomId, type: data.type, at: Date.now() });
            // Accept: jangan hapus incomingCall langsung, biar AcceptOverlay bisa pindah ke MirrorOverlay.
            // Decline/End/Cancel/Missed: hapus incomingCall.
            if (data.type !== "CALL_ACCEPTED") setIncomingCall(null);
          }
        } catch (err) {
          console.error("WS Error:", err);
        }
      };
    };

    connect();

    const handleSessionChanged = () => connect();
    window.addEventListener("session-changed", handleSessionChanged);

    return () => {
      isMounted = false;
      window.removeEventListener("session-changed", handleSessionChanged);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [playEndedSound]);

  return (
    <WebSocketContext.Provider value={{ onlineUsers, isWsReady, lastMessage, incomingCall, clearIncomingCall, callSignal, clearCallSignal, callRoomState, clearCallRoomState, sendCallSignal }}>
      {children}
    </WebSocketContext.Provider>
  );
}
