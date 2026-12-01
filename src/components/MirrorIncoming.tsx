"use client";

import { useEffect, useState } from "react";
import { useWebSocket } from "@/app/WebSocketProvider";
import MirrorOverlay from "./MirrorOverlay";

type UserProfile = {
  username: string;
  yourname: string;
  avatar: string | null;
};

export default function MirrorIncoming() {
  const { incomingCall, clearIncomingCall } = useWebSocket();
  const [callerProfile, setCallerProfile] = useState<UserProfile | null>(null);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (!incomingCall) {
      setIsOpen(false);
      setCallerProfile(null);
      return;
    }

    setIsOpen(true);

    const fetchCaller = async () => {
      try {
        const session = localStorage.getItem("session");
        if (!session) return;
        const res = await fetch("/api/users/mutual", {
          headers: { Authorization: `Bearer ${session}` },
        });
        const data = (await res.json()) as { success: boolean; users: UserProfile[] };
        if (data.success) {
          const found = data.users.find((u: any) => u.id === incomingCall.callerId);
          if (found) {
            setCallerProfile(found);
          }
        }
      } catch {}
    };

    fetchCaller();
  }, [incomingCall]);

  const handleClose = () => {
    setIsOpen(false);
    clearIncomingCall();
  };

  if (!incomingCall || !isOpen) return null;

  return (
    <MirrorOverlay
      isOpen={isOpen}
      onClose={handleClose}
      name={callerProfile?.yourname || "Unknown"}
      username={callerProfile?.username || ""}
      receiverId={incomingCall.callerId}
      avatar={callerProfile?.avatar || null}
      type={incomingCall.callType}
      isIncoming={true}
    />
  );
}
