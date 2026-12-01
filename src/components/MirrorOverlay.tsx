"use client";

import { useEffect, useRef, useState } from "react";
import { X, PhoneDisconnect } from "@phosphor-icons/react/dist/ssr";
import { useWebSocket } from "@/app/WebSocketProvider";

type MirrorOverlayProps = {
  isOpen: boolean;
  onClose: () => void;
  name?: string;
  username?: string;
  receiverId?: string;
  avatar?: string | null;
  type?: "audio" | "video";
  mutuals?: string[];
  isIncoming?: boolean;
};

export default function MirrorOverlay({
  isOpen,
  onClose,
  name,
  username,
  receiverId,
  avatar,
  type = "video",
  mutuals = [],
  isIncoming = false,
}: MirrorOverlayProps) {
  const { callSignal, clearCallSignal, callSdpSignal, clearCallSdpSignal, sendCallSignal } = useWebSocket();
  const [status, setStatus] = useState(isIncoming ? "incoming call..." : "connecting...");
  const [elapsed, setElapsed] = useState(0);
  const [callId, setCallId] = useState<string | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);
  const localRef = useRef<HTMLVideoElement>(null);
  const remoteRef = useRef<HTMLVideoElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const isCallerRef = useRef(!isIncoming);

  const isConnected = status.startsWith("connected");
  const isAudioOnly = type === "audio";

  const formatTime = (totalSeconds: number) => {
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const handleClose = () => {
    if (callId && chatId) {
      sendCallSignal({ type: "CALL_ENDED", callId, chatId });
      fetch("/api/call/end", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("session")}`,
        },
        body: JSON.stringify({ callId, chatId }),
      }).catch(() => {});
    }
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    if (localRef.current) localRef.current.srcObject = null;
    if (remoteRef.current) remoteRef.current.srcObject = null;
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    setStatus(isIncoming ? "incoming call..." : "connecting...");
    setElapsed(0);
    setCallId(null);
    setChatId(null);
    clearCallSignal();
    clearCallSdpSignal();
    onClose();
  };

  useEffect(() => {
    if (!isConnected) return;
    const timer = setInterval(() => setElapsed((prev) => prev + 1), 1000);
    return () => clearInterval(timer);
  }, [isConnected]);

  const createPeerConnection = async () => {
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }],
      bundlePolicy: "max-bundle",
    });

    const localStream = await navigator.mediaDevices.getUserMedia({
      video: type === "video",
      audio: true,
    });
    localStreamRef.current = localStream;
    if (localRef.current) localRef.current.srcObject = localStream;

    localStream.getTracks().forEach((track) => {
      pc.addTransceiver(track, { direction: "sendonly" });
    });

    pc.onicecandidate = (event) => {
      if (event.candidate && callId && chatId) {
        sendCallSignal({
          type: "CALL_ICE",
          callId,
          chatId,
          candidate: event.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (event) => {
      if (remoteRef.current) {
        if (!remoteRef.current.srcObject) {
          remoteRef.current.srcObject = new MediaStream();
        }
        (remoteRef.current.srcObject as MediaStream).addTrack(event.track);
        remoteRef.current.play().catch(() => {});
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        setStatus("connected");
      } else if (pc.connectionState === "disconnected" || pc.connectionState === "failed") {
        setStatus("failed: connection lost");
      }
    };

    pcRef.current = pc;
    return pc;
  };

  const processPendingCandidates = async (pc: RTCPeerConnection) => {
    for (const candidate of pendingCandidatesRef.current) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {}
    }
    pendingCandidatesRef.current = [];
  };

  const handleOffer = async (data: any) => {
    const pc = await createPeerConnection();
    await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);

    const res = await fetch("/api/call/session", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${localStorage.getItem("session")}`,
      },
      body: JSON.stringify({ sdp: answer.sdp }),
    });
    const sessionData = (await res.json()) as { sessionDescription?: RTCSessionDescriptionInit };
    if (sessionData.sessionDescription) {
      await pc.setRemoteDescription(new RTCSessionDescription(sessionData.sessionDescription));
    }

    sendCallSignal({
      type: "CALL_ANSWER",
      callId,
      chatId,
      sdp: answer.sdp,
    });

    await processPendingCandidates(pc);
  };

  const handleAnswer = async (data: any) => {
    if (!pcRef.current) return;
    try {
      await pcRef.current.setRemoteDescription(new RTCSessionDescription(data.sdp));
      await processPendingCandidates(pcRef.current);
    } catch (e) {
      console.error("handleAnswer error:", e);
    }
  };

  const handleIce = async (data: any) => {
    if (!pcRef.current) {
      if (data.candidate) pendingCandidatesRef.current.push(data.candidate);
      return;
    }
    try {
      await pcRef.current.addIceCandidate(new RTCIceCandidate(data.candidate));
    } catch (e) {
      console.error("handleIce error:", e);
    }
  };

  const startCall = async () => {
    if (!receiverId) {
      setStatus("failed: receiver not found");
      return;
    }

    const session = localStorage.getItem("session");
    const res = await fetch("/api/call/create", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session}`,
      },
      body: JSON.stringify({ target_user_id: receiverId, type }),
    });

    const data = (await res.json()) as { success: boolean; callId?: string; chatId?: string; error?: string };
    if (!data.success) {
      setStatus(`failed: ${data.error || "cannot start call"}`);
      return;
    }

    setCallId(data.callId || null);
    setChatId(data.chatId || null);
    setStatus("ringing...");
  };

  useEffect(() => {
    if (!isOpen) return;
    if (isCallerRef.current && receiverId) {
      startCall();
    }
    return () => {
      if (pcRef.current) {
        pcRef.current.close();
        pcRef.current = null;
      }
    };
  }, [isOpen]);

  useEffect(() => {
    if (!callSignal) return;
    if (callSignal.callId !== callId) return;

    if (callSignal.type === "CALL_ACCEPTED") {
      setStatus("connected");
    } else if (callSignal.type === "CALL_ENDED" || callSignal.type === "CALL_DECLINED" || callSignal.type === "CALL_CANCELLED" || callSignal.type === "CALL_MISSED") {
      handleClose();
    }
    clearCallSignal();
  }, [callSignal]);

  useEffect(() => {
    if (!callSdpSignal) return;
    if (callSdpSignal.callId !== callId) return;

    if (callSdpSignal.type === "CALL_OFFER") {
      handleOffer(callSdpSignal);
    } else if (callSdpSignal.type === "CALL_ANSWER") {
      handleAnswer(callSdpSignal);
    } else if (callSdpSignal.type === "CALL_ICE") {
      handleIce(callSdpSignal);
    }
    clearCallSdpSignal();
  }, [callSdpSignal]);

  if (!isOpen) return null;

  return (
    <div className="fixed z-[9999] bg-black flex flex-col overflow-hidden inset-0 md:inset-auto md:bottom-4 md:right-4 md:w-[380px] md:h-[560px] md:rounded-2xl md:shadow-2xl md:border md:border-white/20">
      <div className="flex-1 relative min-h-0 bg-black overflow-hidden">
        <video
          ref={remoteRef}
          autoPlay
          playsInline
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${
            isConnected && !isAudioOnly ? "opacity-100" : "opacity-0"
          }`}
        />

        <video
          ref={localRef}
          autoPlay
          muted
          playsInline
          className={`object-cover bg-zinc-900 transition-all duration-500 ease-in-out ${
            isAudioOnly
              ? "hidden"
              : isConnected
                ? "absolute bottom-24 right-4 w-28 md:w-20 md:bottom-20 aspect-[3/4] rounded-2xl border border-white/30 shadow-lg z-10"
                : "absolute inset-0 w-full h-full"
          }`}
        />

        {isAudioOnly && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-b from-zinc-950 via-black to-zinc-950 px-6">
            {avatar ? (
              <img
                src={avatar}
                alt={name || "Avatar"}
                className="w-28 h-28 md:w-32 md:h-32 rounded-full object-cover border border-white/20 shadow-2xl"
              />
            ) : (
              <div className="w-28 h-28 md:w-32 md:h-32 rounded-full bg-zinc-800 flex items-center justify-center text-white text-4xl font-bold border border-white/20 shadow-2xl">
                {(name || "M")?.charAt(0)?.toUpperCase()}
              </div>
            )}
            <p className="text-white font-bold text-xl mt-5 text-center leading-tight">{name || "Mirror"}</p>
            {username && <p className="text-white/60 text-sm mt-1">@{username}</p>}
            {mutuals.length > 0 && (
              <p className="text-white/50 text-xs mt-2 text-center">
                Mutual: {mutuals.slice(0, 2).join(", ")}
                {mutuals.length > 2 ? ` +${mutuals.length - 2} more` : ""}
              </p>
            )}
            <p className="text-white/70 text-xs mt-4 tracking-wide">
              {isConnected ? formatTime(elapsed) : status}
            </p>
          </div>
        )}

        {!isAudioOnly && !isConnected && !status.startsWith("failed") && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/30 pointer-events-none">
            <p className="text-white font-bold text-lg">
              {isIncoming ? `Incoming call from ${name || "Unknown"}` : name ? `Calling ${name}...` : "Calling..."}
            </p>
            {username && <p className="text-white/70 text-xs mt-1">@{username}</p>}
            <p className="text-white/70 text-xs mt-1">{status}</p>
          </div>
        )}

        <div className="absolute top-0 left-0 right-0 flex items-center justify-between px-4 py-3 bg-gradient-to-b from-black/60 to-transparent z-20">
          <div>
            <p className="font-bold text-white leading-none">{name || "Mirror"}</p>
            <p className="text-xs text-white/70 mt-1">{isConnected ? formatTime(elapsed) : status}</p>
          </div>
          <button onClick={handleClose} className="p-2 rounded-full bg-black/40 text-white backdrop-blur">
            <X size={20} />
          </button>
        </div>

        {status.startsWith("failed") && (
          <p className="absolute top-16 left-4 right-4 text-center text-red-400 text-xs bg-black/60 rounded-lg py-2 px-3 break-words z-20">
            {status}
          </p>
        )}

        <div className="absolute bottom-0 left-0 right-0 flex justify-center py-5 bg-gradient-to-t from-black/60 to-transparent z-20">
          <button
            onClick={handleClose}
            className="w-14 h-14 rounded-full bg-red-500 text-white flex items-center justify-center active:scale-95 shadow-lg"
          >
            <PhoneDisconnect size={26} weight="fill" />
          </button>
        </div>
      </div>
    </div>
  );
}
