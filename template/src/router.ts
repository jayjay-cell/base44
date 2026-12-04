// A tiny hash router: "#/about" renders the page registered as "/about" in App.tsx.
// Links are plain anchors: <a href="#/about">About</a>.
import { useEffect, useState } from "react";

const current = () => window.location.hash.slice(1) || "/";

export function useRoute() {
  const [route, setRoute] = useState(current);
  useEffect(() => {
    const onChange = () => {
      setRoute(current());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}
