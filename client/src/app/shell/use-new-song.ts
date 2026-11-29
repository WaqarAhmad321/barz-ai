import { useNavigate } from "react-router";
import { newSongLocationState } from "@/shared/shell/intents";

export function useStartNewSong(): () => void {
  const navigate = useNavigate();
  return () => {
    void navigate("/", { state: newSongLocationState });
  };
}
