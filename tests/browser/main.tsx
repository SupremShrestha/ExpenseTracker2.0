import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import Account from "../../src/app/Account";
import "../../src/styles/index.css";

// Exercise the account screens and IndexedDB without starting cloud sync.
createRoot(document.getElementById("root")!).render(
    <StrictMode>
        <Account userId="playwright-local" email={null} authenticated={false} />
    </StrictMode>,
);
