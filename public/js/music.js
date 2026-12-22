// Background music, started by the envelope tap.
// Prefers a self-hosted audio file (the only thing iPhones will reliably play from a tap);
// falls back to the YouTube video, which works on Android and desktop but not iOS Safari.
(() => {
  const AUDIO_SRC = "/audio/song.mp3";   // put the file in public/audio/; "" to always use YouTube
  const VIDEO_ID = "dJZcpd_sqUg";        // Halid Muslimović – Nevjesta
  const START_AT = 0;                    // seconds into the song to start from
  const VOLUME = 0.7;                    // 0–1, faded in (iOS ignores volume and plays at device volume)

  let backend = null, wantPlay = false, resumeOnShow = false;

  function fade(setVolume) {
    let v = 0;
    setVolume(0);
    const id = setInterval(() => {
      v = Math.min(VOLUME, v + 0.05);
      setVolume(v);
      if (v >= VOLUME) clearInterval(id);
    }, 150);
  }

  // --- Self-hosted file -----------------------------------------------------
  function audioBackend() {
    const audio = new Audio();
    audio.loop = true;
    audio.preload = "auto";
    audio.addEventListener("loadedmetadata", () => { audio.currentTime = START_AT; }, { once: true });
    audio.addEventListener("error", () => {
      backend = youtubeBackend();         // file missing or unplayable
      if (wantPlay) backend.play();
    }, { once: true });
    audio.src = AUDIO_SRC;
    return {
      play() {
        fade((v) => { audio.volume = v; });
        audio.play().catch(() => {});      // blocked → retried on the next tap
      },
      pause: () => audio.pause(),
      playing: () => !audio.paused,
    };
  }

  // --- YouTube fallback -----------------------------------------------------
  function youtubeBackend() {
    let player, ready = false;
    window.onYouTubeIframeAPIReady = () => {
      player = new YT.Player("yt-player", {
        width: 200,
        height: 200,
        videoId: VIDEO_ID,
        playerVars: { playsinline: 1, controls: 0, disablekb: 1, rel: 0, loop: 1, playlist: VIDEO_ID, start: START_AT, origin: location.origin },
        events: { onReady: () => { ready = true; if (wantPlay) self.play(); } },
      });
    };
    const tag = document.createElement("script");
    tag.src = "https://www.youtube.com/iframe_api";
    document.head.append(tag);

    const self = {
      play() {
        if (!ready) return;
        player.unMute();
        player.playVideo();
        fade((v) => player.setVolume(v * 100));
      },
      pause: () => ready && player.pauseVideo(),
      playing: () => ready && player.getPlayerState() === YT.PlayerState.PLAYING,
    };
    return self;
  }

  backend = AUDIO_SRC ? audioBackend() : youtubeBackend();

  // Fired synchronously from the envelope tap, so it still counts as a user gesture.
  document.addEventListener("invitation:open", () => {
    wantPlay = true;
    backend.play();
  });

  // If the first start was blocked, any later tap tries again (Safari only trusts click/touchend).
  function retry() {
    if (!wantPlay) return;
    if (backend.playing()) {
      document.removeEventListener("click", retry);
      document.removeEventListener("touchend", retry);
    } else {
      backend.play();
    }
  }
  document.addEventListener("click", retry);
  document.addEventListener("touchend", retry);

  // Don't keep playing in a background tab.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && backend.playing()) {
      resumeOnShow = true;
      backend.pause();
    } else if (!document.hidden && resumeOnShow) {
      resumeOnShow = false;
      backend.play();
    }
  });
})();
