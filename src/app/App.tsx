import IsolationProbe from "./IsolationProbe";
import OpenCvProbe from "./OpenCvProbe";
import RestorationProbe from "./RestorationProbe";
import RestorationPage from "./RestorationPage";
import SettingsPage from "./SettingsPage";

export default function App() {
  const path = window.location.pathname;

  if (import.meta.env.DEV && path === "/__dev/isolation") {
    return <IsolationProbe />;
  }

  if (import.meta.env.DEV && path === "/__dev/opencv") {
    return <OpenCvProbe />;
  }

  if (import.meta.env.DEV && path === "/__dev/restoration") {
    return <RestorationProbe />;
  }

  if (path === "/settings") {
    return <SettingsPage />;
  }

  return <RestorationPage />;
}
