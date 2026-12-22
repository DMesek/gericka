// Location maps: Mapbox static image with a flag pinned at the centre.
// Without a token, falls back to a Google Maps embed so local dev still shows something.
(() => {
  const MAPBOX_TOKEN = "pk.eyJ1IjoibWVzZWstZGV2IiwiYSI6ImNteHltMmowaDAwbjQyeXF3MDQxaXBlOGQifQ.jWHJW9oOwwToqSlop7h9Gg"; // public token (pk.…) from account.mapbox.com, restricted to your domain
  const STYLE = "mapbox/light-v11";
  const W = 480, H = 340;            // matches .map height; @2x for sharp phones

  document.querySelectorAll(".map[data-lat]").forEach((map) => {
    const { lat, lon, zoom, label } = map.dataset;
    if (MAPBOX_TOKEN.startsWith("pk.")) {
      const img = new Image(W, H);
      img.alt = `Karta – ${label}`;
      img.loading = "lazy";
      img.decoding = "async";
      img.src = `https://api.mapbox.com/styles/v1/${STYLE}/static/${lon},${lat},${zoom}/${W}x${H}@2x`
        + `?attribution=false&access_token=${MAPBOX_TOKEN}`;
      map.prepend(img);
    } else {
      map.classList.add("fallback");
      const frame = document.createElement("iframe");
      frame.src = `https://www.google.com/maps?q=${lat},${lon}&z=${zoom}&output=embed`;
      frame.loading = "lazy";
      frame.title = `Karta – ${label}`;
      map.prepend(frame);
    }
  });
})();
