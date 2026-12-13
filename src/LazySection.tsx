import { Component, Suspense, type ReactNode } from "react";

// A failed download (e.g. during an app update) should leave the rest of
// the page usable. React.lazy caches rejections until the page reloads.
export default class LazySection extends Component<{ children: ReactNode }> {
    state = { failed: false };

    static getDerivedStateFromError() {
        return { failed: true };
    }

    render() {
        if (this.state.failed) {
            return (
                <p className="center" role="alert">
                    Couldn’t load this section.{" "}
                    <button onClick={() => location.reload()}>Reload app</button>
                </p>
            );
        }
        return (
            <Suspense fallback={<p role="status" className="muted center">Loading…</p>}>
                {this.props.children}
            </Suspense>
        );
    }
}
