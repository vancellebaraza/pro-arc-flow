import { createFileRoute } from "@tanstack/react-router";
import AboutUs from "@/components/aboutus";
import ClassicAboutUs from "@/components/classic/AboutUs";
import { useReleased } from "@/lib/release";

export const Route = createFileRoute("/about")({
  component: AboutPage,
});

function AboutPage() {
  return useReleased() ? <AboutUs /> : <ClassicAboutUs />;
}