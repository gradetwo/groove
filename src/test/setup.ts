import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";
import { installWebStorage } from "./webStorage";
installWebStorage();
afterEach(() => {
  cleanup();
});
