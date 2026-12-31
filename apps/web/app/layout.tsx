import "./globals.css";
export const metadata = {
  title: "CampusMart · IIT Roorkee",
  description: "Find it on campus.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
