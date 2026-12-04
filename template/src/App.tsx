import { useRoute } from "./router";
import Home from "./pages/Home";

// Every page is registered here. Route "/" is Home; "/about" is pages/About.tsx, etc.
const routes: Record<string, () => React.JSX.Element> = {
  "/": Home,
};

export default function App() {
  const route = useRoute();
  const Page = routes[route] ?? Home;
  return <Page />;
}
