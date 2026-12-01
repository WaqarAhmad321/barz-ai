import { GENRES } from "@barz/shared";

export function genreLabel(id: string): string {
  return GENRES.find((genre) => genre.id === id)?.label ?? id;
}

export function moodLabel(mood: string): string {
  return mood.charAt(0).toUpperCase() + mood.slice(1);
}
