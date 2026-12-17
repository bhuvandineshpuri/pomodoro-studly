(function () {
  function getActiveSession() {
    try {
      const permanent = JSON.parse(localStorage.getItem("studly_auth") || "null");
      if (permanent && permanent.loggedIn) return permanent;
      const guest = JSON.parse(sessionStorage.getItem("studly_guest_session") || "null");
      if (guest && guest.loggedIn) return guest;
    } catch (_) {}
    return null;
  }

  window.studlyGetSession = getActiveSession;
  window.studlyLogout = function () {
    try {
      localStorage.removeItem("studly_auth");
      sessionStorage.removeItem("studly_guest_session");
    } catch (_) {}
    window.location.href = "./login.html";
  };

  if (!getActiveSession()) {
    window.location.replace("./login.html");
  }
})();
