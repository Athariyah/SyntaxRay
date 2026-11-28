import { clsx, type ClassValue } from "clsx";

/** Склейка className с отбрасыванием пустых значений. */
export function cn(...values: ClassValue[]): string {
  return clsx(values);
}
