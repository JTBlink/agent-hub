export function desktop(image, w, h, remote) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  const scale = Math.max(w / image.width, h / image.height);
  ctx.drawImage(
    image,
    w - image.width * scale,
    0,
    image.width * scale,
    image.height * scale,
  );
  if (remote) {
    const left = Math.round(w * 0.186);
    ctx.fillStyle = "#121b24";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#1b2935";
    ctx.fillRect(0, 0, w, 42);
    ctx.fillRect(0, 0, left, h);
    ctx.fillStyle = "#304352";
    ctx.fillRect(0, 88, left, 34);
    ctx.font = "14px system-ui";
    ctx.fillStyle = "#dce6ef";
    ctx.fillText("Herdr   /   远程", 16, 26);
    ctx.fillText(
      "●  build-01     /     demo-web       ›       zsh     ×      ＋",
      left + 18,
      26,
    );
    ctx.fillText("远程机器", 16, 70);
    ctx.fillText("▾   build-01", 16, 110);
    ctx.fillText("      demo-web", 16, 147);
    ctx.fillText("›   staging", 16, 192);
    ctx.font = "15px monospace";
    const lines = [
      "❯ npm run build",
      "",
      "  vite 7.3.1   building for production...",
      "  ✓  2184 modules transformed.",
      "",
      "  dist/index.html                    1.28 kB",
      "  dist/assets/index-D4g.js         394.08 kB",
      "  dist/assets/terminal-F8a.js      542.17 kB",
      "",
      "  (!) Some chunks are larger than 500 kB.",
      "  Consider using dynamic import() to split the bundle.",
      "",
      "  ✓  built in 2.64s",
      "",
      "demo-web  git:(main)  ❯  ▍",
    ];
    lines.forEach((line, i) => {
      ctx.fillStyle =
        i === 9 || i === 10
          ? "#f8c883"
          : i === 3 || i === 12
            ? "#79dfbb"
            : i === 0 || i === 14
              ? "#80c8ff"
              : "#d0d9e3";
      ctx.fillText(line, left + 24, 85 + i * 25);
    });
  }
  return c;
}
