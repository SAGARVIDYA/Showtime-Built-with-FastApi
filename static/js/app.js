const state = {
  movies: [],
  theatres: [],
  selectedLocation: { lat: 13.0827, lon: 80.2707, label: "Chennai" },
  selectedTheatre: null,
  selectedMovie: null,
  booking: { step: 1, movieId: null, theatreId: null, date: "", time: "", tickets: 0, seats: [], availableSeats: [], customerName: "" },
  map: null,
  markers: []
};

const imageUrl = (path, size = "w780") => path ? `https://image.tmdb.org/t/p/${size}${path}` : "";
const escapeHtml = (value) => String(value ?? "")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;").replaceAll("'", "&#039;");

async function api(path, options = {}) {
  const response = await fetch(path, { headers: { "Accept": "application/json" }, ...options });
  let data = null;
  try { data = await response.json(); } catch (_) {}
  if (!response.ok) {
    const detail = data?.detail || `Request failed (${response.status})`;
    throw new Error(typeof detail === "string" ? detail : "The request could not be completed.");
  }
  return data;
}

function toast(message, type = "info") {
  const item = document.createElement("div");
  item.className = `toast ${type === "error" ? "error" : ""}`;
  item.textContent = message;
  document.querySelector("#toastRegion").append(item);
  setTimeout(() => item.remove(), 4200);
}

async function loadPopular() {
  const grid = document.querySelector("#movieGrid");
  grid.innerHTML = Array.from({ length: 10 }, () => '<div class="loading-card"></div>').join("");
  try {
    const data = await api("/movies");
    state.movies = data.results || [];
    renderMovies(state.movies);
    if (state.movies[0]) setHero(state.movies[0]);
  } catch (error) { grid.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`; toast(error.message, "error"); }
}

function setHero(movie) {
  document.querySelector("#heroBackdrop").style.setProperty("--hero-bg", `url('${imageUrl(movie.backdrop_path, "original")}')`);
  document.querySelector("#heroBackdrop").style.backgroundImage = `linear-gradient(90deg, rgba(9,7,15,.98) 5%, rgba(9,7,15,.74) 43%, rgba(9,7,15,.12) 75%), linear-gradient(0deg, #09070f 0%, transparent 28%), url('${imageUrl(movie.backdrop_path, "original")}')`;
  document.querySelector("#heroBackdrop").style.backgroundSize = "cover";
  document.querySelector("#heroBackdrop").style.backgroundPosition = "center 22%";
  document.querySelector("#heroTitle").textContent = movie.title;
  document.querySelector("#heroMeta").innerHTML = `<span class="rating">★ ${(Number(movie.vote_average) || 0).toFixed(1)}</span><span>${escapeHtml(movie.release_date?.slice(0, 4) || "Release TBA")}</span><span>TMDB</span>`;
  document.querySelector("#heroOverview").textContent = movie.overview || "Overview unavailable.";
  document.querySelector("#heroBook").onclick = () => openBooking(movie);
  document.querySelector("#heroDetails").onclick = () => openMovieDetail(movie);
}

function renderMovies(movies) {
  const grid = document.querySelector("#movieGrid");
  if (!movies.length) { grid.innerHTML = '<p class="empty-state">No movies found.</p>'; return; }
  grid.innerHTML = movies.map(movie => `
    <article class="movie-card" data-movie-id="${movie.id}">
      <div class="poster-shell" tabindex="0" role="button" aria-label="View ${escapeHtml(movie.title)} details">
        ${movie.poster_path ? `<img src="${imageUrl(movie.poster_path)}" alt="${escapeHtml(movie.title)} poster" loading="lazy">` : '<div class="loading-card"></div>'}
        <div class="poster-overlay"><button class="primary-button" type="button" data-book="${movie.id}">Book Now</button></div>
      </div>
      <h3>${escapeHtml(movie.title)}</h3>
      <div class="movie-card-meta"><span>★ ${(Number(movie.vote_average) || 0).toFixed(1)}</span><span>${escapeHtml(movie.release_date?.slice(0, 4) || "TBA")}</span></div>
    </article>`).join("");
  grid.querySelectorAll("[data-book]").forEach(button => button.addEventListener("click", () => openBooking(state.movies.find(movie => movie.id === Number(button.dataset.book)))));
  grid.querySelectorAll(".poster-shell").forEach((shell, index) => {
    shell.addEventListener("click", () => openMovieDetail(movies[index]));
    shell.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") openMovieDetail(movies[index]); });
  });
}

async function searchMovies() {
  const query = document.querySelector("#movieSearch").value.trim();
  if (!query) { renderMovies(state.movies); return; }
  const grid = document.querySelector("#movieGrid");
  grid.innerHTML = '<div class="loading-card"></div>'.repeat(5);
  try { const data = await api(`/movies/search?query=${encodeURIComponent(query)}`); renderMovies(data.results || []); }
  catch (error) { grid.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`; toast(error.message, "error"); }
}

async function openMovieDetail(movie) {
  try {
    const detail = await api(`/movies/${movie.id}`);
    const modal = document.querySelector("#movieModal");
    document.querySelector("#detailModal").innerHTML = `
      <button class="modal-close" type="button" aria-label="Close details" id="closeDetail">×</button>
      ${detail.poster_path ? `<img src="${imageUrl(detail.poster_path, "w500")}" alt="${escapeHtml(detail.title)} poster">` : '<div></div>'}
      <div class="detail-copy">
        <p class="section-kicker">TMDB movie detail</p>
        <h2 id="detailTitle">${escapeHtml(detail.title)}</h2>
        <div class="detail-stats"><span>★ ${(Number(detail.vote_average) || 0).toFixed(1)}</span><span>${escapeHtml(detail.release_date || "TBA")}</span><span>${detail.runtime ? `${detail.runtime} min` : "Runtime TBA"}</span></div>
        <p>${escapeHtml(detail.overview || "Overview unavailable.")}</p>
        <p>${(detail.genres || []).map(genre => escapeHtml(genre.name)).join(" · ")}</p>
        <button class="primary-button" type="button" id="detailBook">Book Now <span aria-hidden="true">→</span></button>
      </div>`;
    modal.hidden = false;
    document.querySelector("#closeDetail").onclick = () => { modal.hidden = true; };
    document.querySelector("#detailBook").onclick = () => { modal.hidden = true; openBooking(detail); };
  } catch (error) { toast(error.message, "error"); }
}

function initMap() {
  if (state.map) return;
  state.map = L.map("theatreMap", { zoomControl: true }).setView([state.selectedLocation.lat, state.selectedLocation.lon], 12);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
  }).addTo(state.map);
}

async function loadTheatres() {
  initMap();
  const list = document.querySelector("#theatreList");
  list.innerHTML = '<div class="loading-card"></div>'.repeat(3);
  try {
    const data = await api(`/theatres/nearby?lat=${state.selectedLocation.lat}&lon=${state.selectedLocation.lon}&radius=10000`);
    state.theatres = data.theatres || [];
    state.markers.forEach(marker => marker.remove());
    state.markers = [];
    if (!state.theatres.length) {
      list.innerHTML = '<p class="empty-state">No cinemas returned near this location.</p>';
      state.map.setView([state.selectedLocation.lat, state.selectedLocation.lon], 12);
      return;
    }
    list.innerHTML = state.theatres.map((theatre, index) => `
      <button class="theatre-card ${index === 0 ? "selected" : ""}" type="button" data-theatre="${escapeHtml(theatre.theatre_id)}">
        <strong>${escapeHtml(theatre.name)}</strong>
        <span>${escapeHtml(theatre.address || "Address not available")}</span>
        <span class="distance">${theatre.distance_km.toFixed(1)} km away</span>
      </button>`).join("");
    state.selectedTheatre = state.theatres[0];
    list.querySelectorAll(".theatre-card").forEach(card => card.addEventListener("click", () => {
      list.querySelectorAll(".theatre-card").forEach(item => item.classList.remove("selected"));
      card.classList.add("selected");
      state.selectedTheatre = state.theatres.find(theatre => theatre.theatre_id === card.dataset.theatre);
      state.map.setView([state.selectedTheatre.latitude, state.selectedTheatre.longitude], 14);
    }));
    state.theatres.forEach(theatre => {
      const marker = L.marker([theatre.latitude, theatre.longitude]).addTo(state.map)
        .bindPopup(`<strong>${escapeHtml(theatre.name)}</strong><br>${escapeHtml(theatre.address || "Address not available")}<br><a href="${escapeHtml(theatre.osm_link)}" target="_blank" rel="noopener">OpenStreetMap</a>`);
      state.markers.push(marker);
    });
    const bounds = L.latLngBounds(state.theatres.map(theatre => [theatre.latitude, theatre.longitude]).concat([[state.selectedLocation.lat, state.selectedLocation.lon]]));
    state.map.fitBounds(bounds, { padding: [30, 30], maxZoom: 13 });
  } catch (error) { list.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`; toast(error.message, "error"); }
}

function openBooking(movie) {
  state.booking = { step: 1, movieId: movie.id, theatreId: null, date: "", time: "", tickets: 0, seats: [], availableSeats: [], customerName: "" };
  state.selectedMovie = movie;
  document.querySelector("#bookingModal").hidden = false;
  renderBookingStep();
}

function renderBookingStep() {
  const step = state.booking.step;
  document.querySelector("#stepIndicator").innerHTML = Array.from({ length: 6 }, (_, index) => `<span class="${index < step ? "active" : ""}"></span>`).join("");
  const container = document.querySelector("#bookingStep");
  if (step === 1) {
    container.innerHTML = `<h2>Select movie</h2><div class="option-card selected"><strong>${escapeHtml(state.selectedMovie.title)}</strong><small>TMDB · ${escapeHtml(state.selectedMovie.release_date?.slice(0, 4) || "TBA")}</small></div><div class="step-actions"><button class="primary-button" type="button" id="nextStep">Next →</button></div>`;
  }
  if (step === 2) {
    container.innerHTML = `<h2>Select a real nearby theatre</h2><div class="step-grid">${state.theatres.map(theatre => `<button class="option-card ${state.booking.theatreId === theatre.theatre_id ? "selected" : ""}" type="button" data-theatre-step="${escapeHtml(theatre.theatre_id)}"><strong>${escapeHtml(theatre.name)}</strong><small>${escapeHtml(theatre.address || "Address not available")} · ${theatre.distance_km.toFixed(1)} km</small></button>`).join("")}</div><div class="step-actions"><button class="secondary-button" type="button" data-back>Back</button><button class="primary-button" type="button" id="nextStep">Next →</button></div>`;
  }
  if (step === 3) {
    const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
    const dateValue = state.booking.date || tomorrow.toISOString().slice(0, 10);
    container.innerHTML = `<h2>Select simulated date and showtime</h2><p class="empty-state">Schedules and seats below are simulated for this demo.</p><div class="form-row"><label class="form-field">Date<input id="showDate" type="date" value="${dateValue}" min="${new Date().toISOString().slice(0, 10)}"></label><div class="form-field">Showtime<div class="step-grid">${["10:30", "13:45", "18:30", "21:15"].map(time => `<button class="option-card ${state.booking.time === time ? "selected" : ""}" type="button" data-time="${time}"><strong>${time}</strong><small>Simulated showtime</small></button>`).join("")}</div></div></div><div class="step-actions"><button class="secondary-button" type="button" data-back>Back</button><button class="primary-button" type="button" id="nextStep">Next →</button></div>`;
  }
  if (step === 4) {
    const availableSeats = new Set(state.booking.availableSeats);
    const rows = Array.from("ABCDEFGHIJ", row => `
      <div class="seat-row">
        <span class="row-label">${row}</span>
        <div class="row-seats">${Array.from({ length: 10 }, (_, index) => {
          const seat = `${row}${index + 1}`;
          const available = availableSeats.has(seat);
          const selected = state.booking.seats.includes(seat);
          return `<button class="seat ${selected ? "selected" : ""} ${available ? "" : "booked"}" type="button" data-seat="${seat}" aria-label="Seat ${seat}${available ? "" : ", unavailable"}" aria-pressed="${selected}" ${available ? "" : "disabled"}>${index + 1}</button>`;
        }).join("")}</div>
      </div>`).join("");
    container.innerHTML = `<h2>Choose your seats</h2><p class="empty-state">Select up to 10 available seats. Your ticket count updates automatically.</p><div class="screen-wrap"><div class="screen"></div><span>SCREEN</span></div><div class="seat-stage"><div class="seat-grid">${rows}</div></div><div class="seat-legend"><span><i class="legend-seat"></i> Available</span><span><i class="legend-seat selected"></i> Selected</span><span><i class="legend-seat booked"></i> Unavailable</span></div><p class="seat-summary" id="seatSelectionSummary" aria-live="polite">${state.booking.seats.length} seat(s) selected: ${state.booking.seats.join(", ") || "none"}</p><div class="step-actions"><button class="secondary-button" type="button" data-back>Back</button><button class="primary-button" type="button" id="nextStep">Next →</button></div>`;
  }
  if (step === 5) {
    container.innerHTML = `<h2>Booking details</h2><div class="form-row"><label class="form-field">Customer name<input id="customerName" type="text" maxlength="100" value="${escapeHtml(state.booking.customerName)}" placeholder="Enter your name"></label><div class="form-field"><span>Tickets</span><div class="ticket-count-display" id="seatTicketCount">${state.booking.tickets}</div><small class="empty-state">Selected seats: ${escapeHtml(state.booking.seats.join(", "))}</small></div></div><div class="step-actions"><button class="secondary-button" type="button" data-back>Back</button><button class="primary-button" type="button" id="nextStep">Review booking →</button></div>`;
  }
  if (step === 6) {
    const theatre = state.theatres.find(item => item.theatre_id === state.booking.theatreId);
    container.innerHTML = `<h2>Confirm demo booking</h2><div class="demo-ticket"><img src="${imageUrl(state.selectedMovie.poster_path, "w500")}" alt=""><div><h3>${escapeHtml(state.selectedMovie.title)}</h3><p>${escapeHtml(theatre?.name || "Theatre")}</p><p>${escapeHtml(state.booking.date)} · ${escapeHtml(state.booking.time)}</p><p>${escapeHtml(state.booking.customerName)} · ${state.booking.tickets} ticket(s)</p><p class="empty-state">No real reservation or payment will be created.</p></div></div><div class="step-actions"><button class="secondary-button" type="button" data-back>Back</button><button class="primary-button" type="button" id="confirmBooking">Confirm Demo Booking</button></div>`;
  }

  container.querySelectorAll("[data-back]").forEach(button => button.onclick = () => { state.booking.step--; renderBookingStep(); });
  container.querySelectorAll("[data-theatre-step]").forEach(button => button.onclick = () => {
    state.booking.theatreId = button.dataset.theatreStep;
    container.querySelectorAll("[data-theatre-step]").forEach(item => item.classList.remove("selected"));
    button.classList.add("selected");
  });
  container.querySelectorAll("[data-time]").forEach(button => button.onclick = () => {
    state.booking.time = button.dataset.time;
    container.querySelectorAll("[data-time]").forEach(item => item.classList.remove("selected"));
    button.classList.add("selected");
  });
  container.querySelectorAll("[data-seat]").forEach(button => button.onclick = () => {
    const seat = button.dataset.seat;
    if (state.booking.seats.includes(seat)) {
      state.booking.seats = state.booking.seats.filter(item => item !== seat);
    } else {
      if (state.booking.seats.length >= 10) return toast("You can select up to 10 seats.", "error");
      state.booking.seats.push(seat);
    }
    state.booking.tickets = state.booking.seats.length;
    button.classList.toggle("selected", state.booking.seats.includes(seat));
    button.setAttribute("aria-pressed", String(state.booking.seats.includes(seat)));
    const summary = container.querySelector("#seatSelectionSummary");
    summary.textContent = `${state.booking.tickets} seat(s) selected: ${state.booking.seats.join(", ") || "none"}`;
  });
  container.querySelector("#showDate")?.addEventListener("change", event => { state.booking.date = event.target.value; });
  container.querySelector("#customerName")?.addEventListener("input", event => { state.booking.customerName = event.target.value; });
  container.querySelector("#nextStep")?.addEventListener("click", async () => {
    if (step === 2 && !state.booking.theatreId) return toast("Select a theatre first.", "error");
    if (step === 3) {
      state.booking.date = container.querySelector("#showDate")?.value || state.booking.date;
      if (!state.booking.time) return toast("Select a showtime.", "error");
      try {
        const query = new URLSearchParams({
          movie_id: state.booking.movieId,
          theatre_id: state.booking.theatreId,
          show_date: state.booking.date,
          show_time: `${state.booking.time}:00`
        });
        const availability = await api(`/availability?${query}`);
        state.booking.availableSeats = availability.available_seats;
        state.booking.seats = [];
        state.booking.tickets = 0;
      } catch (error) {
        return toast(error.message, "error");
      }
    }
    if (step === 4 && state.booking.seats.length === 0) {
      return toast("Select at least one seat.", "error");
    }
    if (step === 5) {
      state.booking.customerName = container.querySelector("#customerName")?.value.trim() || "";
      if (!state.booking.customerName) return toast("Enter a customer name.", "error");
      if (!Number.isInteger(state.booking.tickets) || state.booking.tickets < 1 || state.booking.tickets > 10) return toast("Tickets must be between 1 and 10.", "error");
    }
    state.booking.step++; renderBookingStep();
  });
  container.querySelector("#confirmBooking")?.addEventListener("click", confirmBooking);
}

async function confirmBooking() {
  try {
    const result = await api("/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        movie_id: state.booking.movieId,
        theatre_id: state.booking.theatreId,
        customer_name: state.booking.customerName,
        tickets: state.booking.tickets,
        seats: state.booking.seats,
        show_date: state.booking.date,
        show_time: `${state.booking.time}:00`
      })
    });
    document.querySelector("#bookingStep").innerHTML = `<div class="confirmation"><p class="section-kicker">Booking confirmed</p><h2>Enjoy the experience</h2><div class="demo-ticket"><img src="${imageUrl(state.selectedMovie.poster_path, "w500")}" alt=""><div><h3>${escapeHtml(result.movie_title)}</h3><p>${escapeHtml(result.theatre_name)}</p><p>${escapeHtml(result.show_date)} · ${escapeHtml(result.show_time)}</p><p>${escapeHtml(result.customer_name)} · ${result.tickets} ticket(s)</p><p><b>Seats:</b> ${escapeHtml(result.seats.join(", "))}</p><p><b>Booking ID:</b> ${escapeHtml(result.booking_id)}</p></div></div><p class="empty-state">Demo booking only. This is not a real cinema reservation.</p><div class="step-actions"><button class="primary-button" type="button" id="closeConfirmed">Done</button></div></div>`;
    document.querySelector("#closeConfirmed").onclick = () => { document.querySelector("#bookingModal").hidden = true; loadBookings(); };
  } catch (error) { toast(error.message, "error"); }
}

async function loadBookings() {
  const grid = document.querySelector("#bookingGrid");
  try {
    const records = await api("/bookings");
    const active = records.filter(record => record.status === "confirmed");
    if (!active.length) { grid.innerHTML = '<p class="empty-state">No active demo bookings yet.</p>'; return; }
    grid.innerHTML = active.map(record => `
      <article class="ticket-card">
        <img src="${imageUrl(record.poster_path || "", "w500")}" alt="${escapeHtml(record.movie_title)} poster" onerror="this.style.visibility='hidden'">
        <div><p class="section-kicker">${escapeHtml(record.status)}</p><h3>${escapeHtml(record.movie_title)}</h3><p>${escapeHtml(record.theatre_name)}</p><p>${escapeHtml(record.show_date)} · ${escapeHtml(record.show_time)}</p><p>${escapeHtml(record.customer_name)} · ${record.tickets} ticket(s)</p><p>ID: ${escapeHtml(record.booking_id.slice(0, 8))}</p></div>
        <button class="cancel-button" type="button" data-cancel="${escapeHtml(record.booking_id)}">Cancel</button>
      </article>`).join("");
    grid.querySelectorAll("[data-cancel]").forEach(button => button.addEventListener("click", async () => {
      if (!window.confirm("Cancel this demo booking?")) return;
      try { await api(`/bookings/${encodeURIComponent(button.dataset.cancel)}`, { method: "DELETE" }); toast("Booking cancelled."); loadBookings(); }
      catch (error) { toast(error.message, "error"); }
    }));
  } catch (error) { grid.innerHTML = `<p class="empty-state">${escapeHtml(error.message)}</p>`; toast(error.message, "error"); }
}

async function useGeolocation() {
  if (!navigator.geolocation) return toast("Geolocation is not supported by this browser.", "error");
  navigator.geolocation.getCurrentPosition(position => {
    state.selectedLocation = { lat: position.coords.latitude, lon: position.coords.longitude, label: "Current location" };
    document.querySelector("#locationLabel").textContent = "Current location";
    loadTheatres();
  }, error => {
    const message = error.code === 1 ? "Location permission denied. Chennai remains selected." : "Could not determine your location. Chennai remains selected.";
    toast(message, "error");
  }, { timeout: 10000, maximumAge: 300000 });
}

document.querySelector("#searchButton").addEventListener("click", searchMovies);
document.querySelector("#movieSearch").addEventListener("keydown", event => { if (event.key === "Enter") searchMovies(); });
document.querySelector("#geoButton").addEventListener("click", useGeolocation);
document.querySelector("#locationButton").addEventListener("click", useGeolocation);
document.querySelector("#refreshBookings").addEventListener("click", loadBookings);
document.querySelector("#closeBooking").addEventListener("click", () => { document.querySelector("#bookingModal").hidden = true; });
document.querySelector("#bookingModal").addEventListener("click", event => { if (event.target.id === "bookingModal") document.querySelector("#bookingModal").hidden = true; });
document.querySelector("#movieModal").addEventListener("click", event => { if (event.target.id === "movieModal") event.target.hidden = true; });

loadPopular();
loadTheatres();
loadBookings();
