//
"use client";

import { useEffect, useRef, useState } from "react";
import { X, PhoneDisconnect } from "@phosphor-icons/react/dist/ssr";

type MirrorOverlayProps = {
  isOpen: boolean;
  onClose: () => void;
  name?: string;
  username?: string;
  receiverId?: string;
  avatar?: string | null;
  type?: "audio" | "video";
  mutuals?: string[];
  // Penyesuaian: roomId khusus seseorang, /call/@B dari PanelCall.
  roomId?: string | null;
  // Penyesuaian: callee = B (yang ditelpon via AcceptOverlay). Caller = A (yang nelpon via PanelCall).
  // Callee gak boleh kirim CALL_INCOMING lagi.
  isCallee?: boolean;
};

type PeerInfo = {
  userId: string;
  sessionId?: string | null;
  trackName?: string | null;
  kind?: string | null;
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
  roomId = null,
  isCallee = false,
}: MirrorOverlayProps) {
  const [status, setStatus] = useState("connecting...");
  const [elapsed, setElapsed] = useState(0);
  const localRef = useRef<HTMLVideoElement>(null);
  const remoteRef = useRef<HTMLVideoElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  // Penyesuaian: peer dari CALL_ROOM_STATE (auth.ts), WS, PC, session sendiri.
  const [peer, setPeer] = useState<PeerInfo | null>(null);
  const [myUserId, setMyUserId] = useState<string>("");
  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const mySessionIdRef = useRef<string>("");
  const myTrackNamesRef = useRef<string[]>([]);
  const peerPulledRef = useRef<string>("");

  const isConnected = status.startsWith("connected");
  const isAudioOnly = type === "audio";

  const formatTime = (totalSeconds: number) => {
    const h = Math.floor(totalSeconds / 3600);
    const m = Math.floor((totalSeconds % 3600) / 60);
    const s = totalSeconds % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const handleClose = () => {
    // Penyesuaian: kasih tau lawan + keluar dari room.
    try {
      if (wsRef.current && wsRef.current.readyState === 1 && roomId) {
        wsRef.current.send(JSON.stringify({ type: "CALL_LEAVE", roomId }));
        if (receiverId) wsRef.current.send(JSON.stringify({ type: "CALL_ENDED", toUserId: receiverId, roomId }));
      }
    } catch {}
    try { wsRef.current?.close(); } catch {}
    wsRef.current = null;
    setPeer(null);
    peerPulledRef.current = "";
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    if (localRef.current) localRef.current.srcObject = null;
    if (remoteRef.current) remoteRef.current.srcObject = null;
    setStatus("connecting...");
    setElapsed(0);
    onClose();
  };

  // Penyesuaian: signaling lewat DATA_DO /ws (auth.ts).
  // A: kirim CALL_INCOMING ke B (receiverId) + CALL_JOIN ke roomId.
  // B: denger CALL_INCOMING, pencet Accept -> kirim CALL_ACCEPTED + CALL_JOIN.
  // Keduanya denger CALL_ROOM_STATE -> tau sessionId + trackName lawan.
  useEffect(() => {
    if (!isOpen) return;
    const session = localStorage.getItem("session");
    if (!session) return;
    try {
      const payload = JSON.parse(atob(session.split(".")[1]));
      setMyUserId(payload.properties?.id || payload.sub || "");
    } catch {}
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${window.location.host}/ws?token=${session}`);
    wsRef.current = ws;
    ws.onopen = () => {
      // Penyesuaian callee: B JANGAN kirim CALL_INCOMING lagi.
      // B itu yang ditelpon, bukan yang nelpon. B cuma kirim CALL_JOIN abis session jadi.
      // A (caller) doank yang kirim CALL_INCOMING.
      if (!isCallee && receiverId && roomId) {
        ws.send(JSON.stringify({ type: "CALL_INCOMING", toUserId: receiverId, roomId, kind: type }));
      }
    };
    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data as string);
        // B Accept: cuma A (caller) yang CALL_JOIN ulang ke room yang sama.
        // B (callee) skip, soalnya B udah CALL_JOIN abis session-nya jadi.
        if (!isCallee && data.type === "CALL_ACCEPTED" && roomId) {
          ws.send(JSON.stringify({ type: "CALL_JOIN", roomId, sessionId: mySessionIdRef.current || null, trackName: myTrackNamesRef.current[0] || null, kind: type }));
        }
        // RoomState: cari anggota lain (bukan diri sendiri) -> itu peer-nya.
        if (data.type === "CALL_ROOM_STATE" && data.roomId === roomId) {
          const members = (data.members || []) as PeerInfo[];
          const other = members.find((m) => m.userId !== myUserId && m.userId !== "" && m.sessionId);
          // Fallback: klo myUserId belum ke-set, ambil member yang sessionId-nya beda sama punya sendiri.
          const fallback = !other ? members.find((m) => m.sessionId && m.sessionId !== mySessionIdRef.current) : null;
          const found = other || fallback || null;
          if (found) setPeer(found);
        }
        // B ditolak / ended: tutup.
        if (data.type === "CALL_DECLINED" || data.type === "CALL_ENDED") {
          // Jangan auto-close klo ini dari diri sendiri, cuma klo dari lawan.
          if (data.fromUserId && data.fromUserId !== myUserId) handleClose();
        }
      } catch {}
    };
    return () => {
      try { ws.close(); } catch {}
      wsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, roomId, receiverId]);

  useEffect(() => {
    if (!isConnected) return;
    const timer = setInterval(() => {
      setElapsed((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isConnected]);

  useEffect(() => {
    if (!isOpen) return;
    let pc: RTCPeerConnection;
    let cancelled = false;

    async function callApi(path: string, body: any) {
      const session = localStorage.getItem("session");
      const res = await fetch(path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session}`,
        },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as any;
      if (!res.ok) throw new Error(`API ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
      if (data.errorCode) throw new Error(`Cloudflare: ${data.errorDescription}`);
      const result = data.session || data.result || data;
      return {
        sessionId: data.sessionId || result.sessionId,
        sessionDescription: result.sessionDescription || data.sessionDescription,
        requiresImmediateRenegotiation: result.requiresImmediateRenegotiation,
      };
    }

    async function run() {
      try {
        pc = new RTCPeerConnection({
          iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }],
          bundlePolicy: "max-bundle",
        });
        pcRef.current = pc;

        const localStream = await navigator.mediaDevices.getUserMedia({
          video: type === "video",
          audio: true,
        });

        localStreamRef.current = localStream;
        if (cancelled) return;
        if (localRef.current) localRef.current.srcObject = localStream;

        const transceivers = localStream
          .getTracks()
          .map((track) => pc.addTransceiver(track, { direction: "sendonly" }));

        await pc.setLocalDescription(await pc.createOffer());

        const newSessionRes = (await callApi("/api/call/session", {
          sdp: pc.localDescription!.sdp,
        })) as any;

        const sessionId = newSessionRes.sessionId;
        mySessionIdRef.current = sessionId;
        await pc.setRemoteDescription(new RTCSessionDescription(newSessionRes.sessionDescription));

        await new Promise((resolve, reject) => {
          pc.addEventListener("iceconnectionstatechange", (ev: any) => {
            if (ev.target.iceConnectionState === "connected") resolve(true);
          });
          setTimeout(() => reject(new Error("connect timeout")), 5000);
        });

        const trackObjects = transceivers.map((t) => ({
          location: "local",
          mid: t.mid,
          trackName: t.sender.track!.id,
        }));
        myTrackNamesRef.current = trackObjects.map((t) => t.trackName);
        // Penyesuaian: kasih tau room kalo kita udah join + punya track apa.
        // Ini yang dibroadcast jadi CALL_ROOM_STATE ke lawan.
        try {
          if (wsRef.current && wsRef.current.readyState === 1 && roomId) {
            wsRef.current.send(JSON.stringify({ type: "CALL_JOIN", roomId, sessionId, trackName: myTrackNamesRef.current[0] || null, kind: type }));
          }
        } catch {}

        await pc.setLocalDescription(await pc.createOffer());

        const newLocalRes = (await callApi("/api/call/tracks", {
          sessionId,
          tracks: trackObjects,
          sdp: pc.localDescription!.sdp,
        })) as any;

        await pc.setRemoteDescription(new RTCSessionDescription(newLocalRes.sessionDescription));

        // Penyesuaian remote-mirror:
        // - Tanpa roomId (mode mirror lama): pull diri sendiri, biar tetep jadi kaca.
        // - Dengan roomId (/call/@B): JANGAN pull diri sendiri. Tunggu peer dari CALL_ROOM_STATE,
        //   baru pull track lawan (sessionId + trackName lawan) di effect peer di bawah.
        //   Biar layar gede-nya keisi video lawan, bukan video sendiri.
        const remoteTrackObjects = roomId
          ? []
          : trackObjects.map((t) => ({
              location: "remote",
              sessionId,
              trackName: t.trackName,
            }));

        const expectedTracks = trackObjects.length;

        // Penyesuaian: klo ada roomId, skip pull diri sendiri. Peer pull di effect bawah.
        if (roomId) {
          setStatus("connected");
          return;
        }

        const remoteTracksPromise = new Promise<MediaStreamTrack[]>((resolve) => {
          const tracks: MediaStreamTrack[] = [];
          pc.ontrack = (e) => {
            tracks.push(e.track);
            if (tracks.length >= expectedTracks) resolve(tracks);
          };
        });

        const newRemoteRes = (await callApi("/api/call/tracks", {
          sessionId,
          tracks: remoteTrackObjects,
        })) as any;

        if (newRemoteRes.requiresImmediateRenegotiation) {
          if (newRemoteRes.sessionDescription?.type === "offer") {
            await pc.setRemoteDescription(new RTCSessionDescription(newRemoteRes.sessionDescription));
            await pc.setLocalDescription(await pc.createAnswer());
            await callApi("/api/call/renegotiate", {
              sessionId,
              sdp: pc.localDescription!.sdp,
            });
          }
        }

        const remoteTracks = await remoteTracksPromise;
        const remoteStream = new MediaStream();
        remoteTracks.forEach((t) => remoteStream.addTrack(t));
        if (cancelled) return;
        if (remoteRef.current) {
          remoteRef.current.srcObject = remoteStream;
          remoteRef.current.play().catch(() => {});
        }
        setStatus("connected");
      } catch (e: any) {
        if (!cancelled) setStatus(`failed: ${e?.message || e}`);
      }
    }

    run();

    return () => {
      cancelled = true;
      pc?.close();
    };
  }, [isOpen, type]);

  // Penyesuaian: begitu peer ketauan dari CALL_ROOM_STATE, pull track lawan.
  // Ini yang bikin layar gede-nya keisi video lawan, bukan mirror sendiri.
  useEffect(() => {
    if (!isOpen || !peer?.sessionId || !peer?.trackName) return;
    if (!roomId) return;
    const key = `${peer.userId}:${peer.sessionId}:${peer.trackName}`;
    if (peerPulledRef.current === key) return;
    peerPulledRef.current = key;
    const pc = pcRef.current;
    const sessionId = mySessionIdRef.current;
    if (!pc || !sessionId) return;
    let cancelledPeer = false;
    (async () => {
      try {
        const session = localStorage.getItem("session");
        const expected = myTrackNamesRef.current.length || 1;
        const tracksPromise = new Promise<MediaStreamTrack[]>((resolve) => {
          const got: MediaStreamTrack[] = [];
          const prev = pc.ontrack;
          pc.ontrack = (e) => {
            got.push(e.track);
            if (prev) (prev as any)(e);
            if (got.length >= expected) resolve(got);
          };
        });
        await pc.setLocalDescription(await pc.createOffer());
        const res = await fetch("/api/call/tracks", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${session}` },
          body: JSON.stringify({
            sessionId,
            roomId,
            tracks: [{ location: "remote", sessionId: peer.sessionId, trackName: peer.trackName }],
            sdp: pc.localDescription!.sdp,
          }),
        });
        const data = (await res.json()) as any;
        const result = data.session || data.result || data;
        const sd = result.sessionDescription || data.sessionDescription;
        if (sd) await pc.setRemoteDescription(new RTCSessionDescription(sd));
        if (data.requiresImmediateRenegotiation || result.requiresImmediateRenegotiation) {
          const sd2 = result.sessionDescription || data.sessionDescription;
          if (sd2?.type === "offer") {
            await pc.setRemoteDescription(new RTCSessionDescription(sd2));
            await pc.setLocalDescription(await pc.createAnswer());
            await fetch("/api/call/renegotiate", {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${session}` },
              body: JSON.stringify({ sessionId, sdp: pc.localDescription!.sdp }),
            });
          }
        }
        const remoteTracks = await tracksPromise;
        if (cancelledPeer) return;
        const remoteStream = new MediaStream();
        remoteTracks.forEach((t) => remoteStream.addTrack(t));
        if (remoteRef.current) {
          remoteRef.current.srcObject = remoteStream;
          remoteRef.current.play().catch(() => {});
        }
        setStatus("connected");
      } catch (e: any) {
        if (!cancelledPeer) setStatus(`failed: ${e?.message || e}`);
      }
    })();
    return () => {
      cancelledPeer = true;
    };
  }, [isOpen, peer, roomId]);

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
              // eslint-disable-next-line @next/next/no-img-element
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
            <p className="text-white/70 text-xs mt-4 tracking-wide">{isConnected ? formatTime(elapsed) : status}</p>
            {!isConnected && !status.startsWith("failed") && (
              <p className="text-white/50 text-xs mt-1">{name ? `Calling ${name}...` : "Calling..."}</p>
            )}
          </div>
        )}
        {!isAudioOnly && !isConnected && !status.startsWith("failed") && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/30 pointer-events-none">
            <p className="text-white font-bold text-lg">{name ? `Calling ${name}...` : "Calling..."}</p>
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
          <p className="absolute top-16 left-4 right-4 text-center text-red-400 text-xs bg-black/60 rounded-lg py-2 px-3 break-words z-20">{status}</p>
        )}
        <div className="absolute bottom-0 left-0 right-0 flex justify-center py-5 bg-gradient-to-t from-black/60 to-transparent z-20">
          <button onClick={handleClose} className="w-14 h-14 rounded-full bg-red-500 text-white flex items-center justify-center active:scale-95 shadow-lg">
            <PhoneDisconnect size={26} weight="fill" />
          </button>
        </div>
      </div>
    </div>
  );
}
