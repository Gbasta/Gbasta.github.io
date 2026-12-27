// the Primel game and solver on the Projects tab
// engine.js does the math, data.js has the best second guess for every first guess,
// and seconds.js has the rest of the top 3 and bottom 3

function start_primel() {

  const box = document.getElementById("primel");
  const total_entropy = Math.log2(prime_list.length); // 13.03 bits, all the information there is
  const color_names = ["grey", "yellow", "green"];
  const guess_names = ["first", "second", "third", "fourth", "fifth", "last"];
  const max_guesses = 6;
  const total_bars = 44; // bars in the chart

  const all_primes = [];
  for (let i = 0; i < prime_list.length; i++) {
    all_primes.push(i);
  }

  let mode = "play"; // "play" is the game on this page, "help" is for a real game
  let guesses = []; // every guess so far, with its outcome and information
  let possible_primes = all_primes; // primes that can still be the answer
  let entropy_list = null; // entropy of every prime as the next guess, null while it's calculating
  let answer = 0;
  let typed = "";
  let painted = null; // the 5 colors you tap in "help" mode
  let result = ""; // "won" or "lost" once the game is over
  let request = 0; // counts the calculations so we can ignore an old one
  let chart_bars = []; // the primes in each bar of the chart
  let chart_prime = 0; // the prime we are looking at in the chart
  let asked_for_seconds = false; // seconds.js only gets loaded once
  let second_rows = null; // every second guess after one first guess, whatever the colors are
  let second_rows_prime = -1; // which first guess that was
  let second_worker = null;

  // entropies for the first guess take a while, so they are saved in data.js
  let first_entropies = null;
  if (typeof first_guess_data != "undefined") {
    first_entropies = first_guess_data.first_entropy.map(entropy => entropy / 1000000);
  }

  box.innerHTML = `
    <div class="pm-top">
      <div class="pm-modes" role="group" aria-label="How to use the solver">
        <button type="button" data-do="mode" data-mode="play">Play here</button>
        <button type="button" data-do="mode" data-mode="help">Help with a real game</button>
      </div>
      <button type="button" class="pm-quiet" data-do="undo">Undo</button>
      <button type="button" class="pm-quiet" data-do="new">New game</button>
    </div>
    <p class="pm-note"></p>
    <div class="pm-tally">
      <p><b class="pm-left"></b> <span class="pm-leftword"></span></p>
      <p><b class="pm-bits"></b> of ${show_bits(total_entropy)} bits</p>
      <div class="pm-bar" role="img"></div>
    </div>
    <ol class="pm-rows"></ol>
    <form class="pm-entry" autocomplete="off">
      <div class="pm-tiles">
        <input id="pm-guess" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="5" autocomplete="off" enterkeyhint="go" aria-label="Your guess, a 5 digit prime" aria-describedby="pm-say">
        <div class="pm-cells"></div>
      </div>
      <button type="submit" class="pm-go"></button>
    </form>
    <p class="pm-say" id="pm-say" aria-live="polite"></p>
    <div class="pm-tip"></div>
    <div class="pm-spread" aria-hidden="true">
      <p>All ${show_count(prime_list.length)} guesses, from the least to the most information. Hover over a bar (or tap it) to see an example.</p>
      <div class="pm-chart">
        <div class="pm-example"></div>
        <div class="pm-bars"></div>
      </div>
      <p class="pm-axis"><span>less information</span><span>more</span></p>
    </div>
    <div class="pm-lists">
      ${get_empty_list("one")}
      ${get_empty_list("two")}
    </div>`;

  const input = find("#pm-guess");


  // ---- small helpers ----

  function find(name) {
    return box.querySelector(name);
  }

  function say(text) {
    find(".pm-say").textContent = text;
  }

  function show_bits(bits) {
    return Math.max(0, bits).toFixed(2);
  }

  function show_count(number) {
    return Math.round(number).toLocaleString("en-US");
  }

  function get_colors(outcome) {
    // turn the index of an outcome back into 5 colors
    const colors = [];
    for (let j = 0; j < 5; j++) {
      colors.push(Math.floor(outcome / powers[j]) % 3);
    }
    return colors;
  }

  function show_average_left(average_left) {
    // 1 prime is left, 4.2 primes are left, 124 primes are left
    if (average_left < 1.05) return "1 prime is left";
    if (average_left < 10) return average_left.toFixed(1) + " primes are left";
    return show_count(average_left) + " primes are left";
  }

  function get_rating(entropy) {
    // put the guess in a bucket, from the worst guess (0) to the best guess (1) we can make right now
    const { best, worst } = get_best_guess();
    const place = (entropy - entropy_list[worst]) / (entropy_list[best] - entropy_list[worst]);
    if (place >= 0.95) return "VERY good";
    if (place >= 0.85) return "good";
    if (place >= 0.55) return "ok";
    if (place >= 0.30) return "bad";
    return "horrible";
  }

  function get_empty_list(name) {
    return `<details class="pm-list" data-list="${name}">
      <summary></summary>
      <p></p>
      <details open><summary>Top 3</summary><ol class="pm-rank"></ol></details>
      <details open><summary>Bottom 3</summary><ol class="pm-rank"></ol></details>
      <details><summary>All of them</summary><ol class="pm-all"></ol></details>
    </details>`;
  }

  function get_use_button(prime, text) {
    return `<button type="button" class="pm-use" data-do="use" data-prime="${prime_list[prime]}">${text}</button>`;
  }


  // ---- entropy of every prime as the next guess ----

  let worker = null;
  try {
    worker = new Worker("primel/worker.js");
    worker.onmessage = function(event) {
      if (event.data.request == request) { // skip it if the game moved on already
        entropy_list = event.data.entropy_list;
        draw_advice();
      }
    };
    worker.onerror = function() {
      worker = null;
      if (request > 0 && entropy_list == null) calculate_here();
    };
  } catch (error) {
    worker = null; // no workers in this browser, so calculate on the page
  }

  function calculate_here() {
    entropy_list = get_entropy_list(possible_primes);
    draw_advice();
  }

  function update_entropies() {
    request += 1;
    if (guesses.length == 0 && first_entropies != null) {
      entropy_list = first_entropies;
    } else if (possible_primes.length <= 80) {
      entropy_list = get_entropy_list(possible_primes);
    } else {
      entropy_list = null;
      if (worker != null) {
        worker.postMessage({ request: request, possible_primes: possible_primes });
      } else {
        setTimeout(calculate_here, 30);
      }
    }
  }

  function get_best_guess() {
    // best prime out of all of them, the best one that can still be the answer, and the worst one
    let best = 0;
    let worst = -1;
    for (const prime of all_primes) {
      if (entropy_list[prime] > entropy_list[best]) best = prime;
      const already_guessed = guesses.some(guess => guess.prime == prime);
      if (!already_guessed && (worst == -1 || entropy_list[prime] <= entropy_list[worst])) worst = prime;
    }
    let best_possible = possible_primes[0];
    for (const prime of possible_primes) {
      if (entropy_list[prime] > entropy_list[best_possible]) best_possible = prime;
    }

    // if they tie or there are only 2 left, we might as well guess one that can win
    if (possible_primes.length <= 2 || entropy_list[best_possible] > entropy_list[best] - 0.00001) {
      best = best_possible;
    }
    return { best: best, best_possible: best_possible, worst: worst };
  }


  // ---- playing ----

  function new_game() {
    guesses = [];
    possible_primes = all_primes;
    typed = "";
    painted = null;
    result = "";
    answer = Math.floor(Math.random() * prime_list.length);
    update_entropies();
    say("");
    draw();
  }

  function add_guess(prime, outcome) {
    const primes_left = get_primes_in_outcome(prime, outcome, possible_primes);
    if (primes_left.length == 0) {
      say("No prime fits those colors. Check the tiles again.");
      return;
    }

    // compare it to the best and worst guess we could have made
    const entropy = get_entropy(get_count_bucket(prime, possible_primes), possible_primes.length);
    let rating = "";
    if (outcome == all_green) {
      rating = "Great guess";
    } else if (entropy_list != null) {
      rating = get_rating(entropy) + " guess";
      rating = rating[0].toUpperCase() + rating.slice(1);
    }

    guesses.push({
      prime: prime,
      outcome: outcome,
      rating: rating,
      entropy: entropy,
      information: Math.log2(possible_primes.length / primes_left.length),
      primes_before: possible_primes,
      primes_left: primes_left.length
    });
    possible_primes = primes_left;
    typed = "";
    painted = null;
    if (outcome == all_green) {
      result = "won";
    } else if (guesses.length == max_guesses) {
      result = "lost";
    }
    update_entropies();
    say("");
    draw(true);
  }

  function submit() {
    if (typed.length < 5) {
      say("Type all five digits first.");
      return;
    }
    const prime = prime_list.indexOf(Number(typed));
    if (prime == -1) {
      return; // the closest prime is already on the screen
    }
    for (const guess of guesses) {
      if (guess.prime == prime) {
        say("You already tried that one.");
        return;
      }
    }

    if (mode == "play") {
      add_guess(prime, get_outcome(prime, answer));
    } else if (painted == null) {
      painted = [0, 0, 0, 0, 0]; // everything starts grey, then you tap the colors
      say("");
      draw();
    } else {
      let outcome = 0;
      for (let j = 0; j < 5; j++) {
        outcome += painted[j] * powers[j];
      }
      add_guess(prime, outcome);
    }
  }

  function undo() {
    if (painted != null) {
      painted = null;
    } else {
      const last = guesses.pop();
      possible_primes = last.primes_before;
      typed = String(prime_list[last.prime]);
      result = "";
      update_entropies();
    }
    say("");
    draw();
  }


  // ---- drawing the page ----

  function draw(flip_last) {
    draw_top();
    draw_information();
    draw_guesses(flip_last);
    draw_input();
    draw_advice();
  }

  function draw_top() {
    for (const button of box.querySelectorAll("[data-mode]")) {
      button.setAttribute("aria-pressed", button.dataset.mode == mode);
    }
    find("[data-do=undo]").hidden = (mode == "play" || (guesses.length == 0 && painted == null));
    if (mode == "play") {
      find("[data-do=new]").textContent = "New game";
      find(".pm-note").textContent = "Try to find the random prime.";
    } else {
      find("[data-do=new]").textContent = "Start over";
      find(".pm-note").innerHTML = 'Playing at <a href="https://converged.yt/primel/" target="_blank" rel="noopener">converged.yt/primel</a>? Put in the prime you guessed there, then tap the tiles until the colors match.';
    }
  }

  function draw_information() {
    const information = show_bits(total_entropy - Math.log2(possible_primes.length));
    find(".pm-left").textContent = show_count(possible_primes.length);
    find(".pm-leftword").textContent = possible_primes.length == 1 ? "prime left" : "primes left";
    find(".pm-bits").textContent = information;

    // one piece of the bar for each guess
    let bar = "";
    for (const guess of guesses) {
      bar += `<i style="width:${(100 * guess.information / total_entropy).toFixed(2)}%"></i>`;
    }
    find(".pm-bar").innerHTML = bar;
    find(".pm-bar").setAttribute("aria-label", information + " of " + show_bits(total_entropy) + " bits of information");
  }

  function draw_guesses(flip_last) {
    let html = "";
    for (let i = 0; i < guesses.length; i++) {
      const guess = guesses[i];
      const colors = get_colors(guess.outcome);
      const names = [];
      let tiles = "";
      for (let j = 0; j < 5; j++) {
        names.push(color_names[colors[j]]);
        tiles += `<span class="pm-t c${colors[j]}" style="--k:${j}">${digits_list[guess.prime][j]}</span>`;
      }

      let luck = "";
      if (guess.information > guess.entropy + 1) luck = ", lucky";
      if (guess.information < guess.entropy - 1) luck = ", unlucky";

      let details = `${show_bits(guess.information)} bits (${show_bits(guess.entropy)} on average${luck}), ${show_count(guess.primes_left)} left`;
      if (guess.information == 0 && guess.outcome == all_green) details = ""; // it was the only one left

      const flip = (flip_last && i == guesses.length - 1) ? " flip" : "";
      html += `<li>
        <div class="pm-tiles${flip}" role="img" aria-label="${prime_list[guess.prime]}: ${names.join(", ")}">${tiles}</div>
        <p><b>${guess.rating}</b><br>${details}</p>
      </li>`;
    }
    find(".pm-rows").innerHTML = html;
  }

  function draw_input() {
    find(".pm-entry").hidden = (result != "");
    find(".pm-entry").classList.toggle("painting", painted != null);
    input.readOnly = (painted != null);
    if (input.value != typed) {
      input.value = typed;
    }

    let tiles = "";
    for (let j = 0; j < 5; j++) {
      if (painted != null) {
        tiles += `<button type="button" class="pm-t c${painted[j]}" data-do="paint" data-spot="${j}" aria-label="${typed[j]}, ${color_names[painted[j]]}. Tap to change">${typed[j]}</button>`;
      } else if (j < typed.length) {
        tiles += `<span class="pm-t on">${typed[j]}</span>`;
      } else if (j == typed.length) {
        tiles += '<span class="pm-t next"></span>';
      } else {
        tiles += '<span class="pm-t"></span>';
      }
    }
    find(".pm-cells").innerHTML = tiles;

    if (mode == "play") {
      find(".pm-go").textContent = "Guess";
    } else if (painted == null) {
      find(".pm-go").textContent = "Next";
    } else {
      find(".pm-go").textContent = "Done";
    }
  }

  function draw_advice() {
    let typed_prime = -1;
    if (typed.length == 5) {
      typed_prime = prime_list.indexOf(Number(typed));
    }

    let html = "";
    if (result != "") {
      html = get_result_text();
    } else if (typed.length == 5 && typed_prime == -1) {
      html = get_not_prime_text();
    } else if (entropy_list == null) {
      html = `<p class="pm-big">Working out the best guess</p><p>Checking all ${show_count(prime_list.length)} primes.</p>`;
    } else if (typed_prime != -1) {
      html = get_typed_guess_text(typed_prime);
    } else {
      html = get_best_guess_text();
    }
    find(".pm-tip").innerHTML = html;

    // the chart and the lists only help if there is still something to choose
    const show = (result == "" && entropy_list != null && possible_primes.length > 2);
    find(".pm-spread").hidden = !show;
    find(".pm-lists").hidden = !show;
    if (show) {
      const prime = typed_prime != -1 ? typed_prime : get_best_guess().best;
      draw_chart(prime);
      draw_lists(prime);
    }
  }

  function get_result_text() {
    let html = "";
    if (result == "won") {
      html += `<p class="pm-big">Great guess!</p><p>You got it in ${guesses.length}. X was ${prime_list[possible_primes[0]]}.</p>`;
    } else if (mode == "play") {
      html += `<p class="pm-big">Out of guesses</p><p>X was ${prime_list[answer]}.</p>`;
    } else if (possible_primes.length == 1) {
      html += `<p class="pm-big">That was guess ${max_guesses}</p><p>X has to be ${prime_list[possible_primes[0]]}.</p>`;
    } else {
      html += `<p class="pm-big">That was guess ${max_guesses}</p><p>There were still ${show_count(possible_primes.length)} primes left.</p>`;
    }
    html += `<button type="button" class="pm-use" data-do="new">${mode == "play" ? "New game" : "Start over"}</button>`;
    return html;
  }

  function get_not_prime_text() {
    const number = Number(typed);
    const closest = get_closest_prime(number);
    let html = "";
    if (number < 10000) {
      html += `<p class="pm-big">${typed} isn't a 5 digit number</p>`;
      html += `<p>The closest 5 digit prime is ${prime_list[closest]}.</p>`;
    } else {
      html += `<p class="pm-big">${typed} isn't prime</p>`;
      html += `<p>${get_factors(number).join(" × ")} = ${typed}. The closest prime to ${typed} is ${prime_list[closest]}.</p>`;
    }
    return html + get_use_button(closest, "Use " + prime_list[closest]);
  }

  function get_typed_guess_text(prime) {
    const { best, worst } = get_best_guess();
    const can_win = possible_primes.includes(prime);
    if (possible_primes.length == 1) {
      if (can_win) {
        return `<p class="pm-big">It has to be ${typed}</p><p>It's the only prime left.</p>`;
      }
      return `<p class="pm-big">${typed} can't be the answer</p><p>The only prime left is ${prime_list[best]}.</p>` + get_use_button(best, "Use " + prime_list[best]);
    }

    const count_bucket = get_count_bucket(prime, possible_primes);
    const entropy = get_entropy(count_bucket, possible_primes.length);
    const average_left = get_average_left(count_bucket, possible_primes.length);
    let html = `<p class="pm-big">${typed} gives ${show_bits(entropy)} bits, and ${show_average_left(average_left)} (on average)</p>`;

    const rating = get_rating(entropy);
    html += `<p>This is ${rating == "ok" ? "an" : "a"} <b>${rating}</b> guess`;
    if (guesses.length > 0) {
      // "good guess, and it could be the answer" or "bad guess, but it could be the answer"
      const bad = (rating == "bad" || rating == "horrible");
      if (can_win) {
        html += (bad ? ", but" : ", and") + " it could be the answer";
      } else {
        html += (bad ? ", and" : ", but") + " it can't be the answer anymore";
      }
    }
    html += ". ";

    if (possible_primes.length > 2) {
      let rank = 1;
      for (const other of all_primes) {
        if (entropy_list[other] > entropy_list[prime] + 0.00001) rank += 1;
      }
      html += `It ranks ${show_count(rank)} out of ${show_count(prime_list.length)}. `;
      if (prime != best) {
        html += `The best is ${prime_list[best]} with ${show_bits(entropy_list[best])} bits`;
        html += prime != worst ? ", and the worst" : ".";
      } else {
        html += "The worst";
      }
      if (prime != worst) {
        html += ` is ${prime_list[worst]} with ${show_bits(entropy_list[worst])}.`;
      }
    }
    html += "</p>";

    if (guesses.length == 0 && first_entropies != null) {
      const second_prime = first_guess_data.second_prime[prime];
      const total = get_total_entropy(get_outcome_list(prime), prime_list.indexOf(second_prime));
      html += `<p>Best second guess after ${typed}, whatever the colors: <b>${second_prime}</b>. The two together give ${show_bits(total)} bits on average.${get_worst_second_text(prime)}</p>`;
    }
    if (prime != best && !(possible_primes.length == 2 && can_win)) {
      html += get_use_button(best, "Use " + prime_list[best]);
    }
    return html;
  }

  function get_best_guess_text() {
    const { best, best_possible, worst } = get_best_guess();
    const guess_name = guess_names[guesses.length];
    if (possible_primes.length == 1) {
      return `<p class="pm-big">It has to be <b>${prime_list[best]}</b></p><p>It's the only prime left.</p>` + get_use_button(best, "Use it");
    }
    if (possible_primes.length == 2) {
      return `<p class="pm-big">Best ${guess_name} guess: <b>${prime_list[best]}</b></p><p>It's either this one or ${prime_list[possible_primes[1]]}.</p>` + get_use_button(best, "Use it");
    }

    // before the first guess there are no colors yet
    if (guesses.length == 0) {
      let html = `<p class="pm-big">Best first guess: <b>${prime_list[best]}</b></p>`;
      html += `<p>It gives ${show_bits(entropy_list[best])} bits on average over all possible primes.</p>`;
      if (first_entropies != null) {
        html += `<p>Best second guess after it, whatever the colors: <b>${first_guess_data.second_prime[best]}</b>.${get_worst_second_text(best)}</p>`;
      }
      html += `<p>Worst first guess: <b>${prime_list[worst]}</b>. It only gives ${show_bits(entropy_list[worst])} bits on average.</p>`;
      return html + get_use_button(best, "Use it");
    }

    // after that, everything is based on the colors we got
    let html = `<p class="pm-big">Best ${guess_name} guess based on the colors</p>`;
    if (best == best_possible) {
      html += get_pick(best, `It could be the answer, and it gives the most information with ${show_bits(entropy_list[best])} bits on average.`);
    } else {
      html += get_pick(best_possible, `It could be the answer, and it gives ${show_bits(entropy_list[best_possible])} bits on average.`);
      html += get_pick(best, `It can't be the answer, but it gives the most information with ${show_bits(entropy_list[best])} bits on average.`);
    }
    html += `<p>Worst ${guess_name} guess: <b>${prime_list[worst]}</b>. It gives ${show_bits(entropy_list[worst])} bits`;
    html += entropy_list[worst] < 0.005 ? ", so you wouldn't learn anything.</p>" : " on average.</p>";

    if (guesses.length == 1 && first_entropies != null) {
      // the best second guess on average isn't always the best one for the colors we got
      const usual = prime_list.indexOf(first_guess_data.second_prime[guesses[0].prime]);
      if (usual != best && usual != best_possible) {
        html += `<p>Whatever the colors, the best second guess after ${prime_list[guesses[0].prime]} is ${prime_list[usual]}. With these colors it gives ${show_bits(entropy_list[usual])} bits.</p>`;
      }
    }
    return html;
  }

  function get_worst_second_text(prime) {
    // the worst second guess after a first guess, whatever the colors are
    if (first_guess_data.worst_second_prime == undefined) {
      return ""; // the browser still has an older data.js
    }
    const worst_second = first_guess_data.worst_second_prime[prime];
    const total = get_total_entropy(get_outcome_list(prime), prime_list.indexOf(worst_second));
    const added = total - first_entropies[prime];
    if (added < 0.005) {
      return ` The worst one is <b>${worst_second}</b>, you'd learn basically nothing from it.`;
    }
    return ` The worst one is <b>${worst_second}</b>, it only adds ${show_bits(added)} bits.`;
  }

  function get_pick(prime, text) {
    return `<div class="pm-pick"><b>${prime_list[prime]}</b><p>${text}</p>${get_use_button(prime, "Use it")}</div>`;
  }


  // ---- chart ----

  function draw_chart(prime) {
    // put every prime in a bar, from the least to the most information
    const lowest = Math.min(...entropy_list);
    const highest = Math.max(...entropy_list);
    chart_bars = [];
    for (let i = 0; i < total_bars; i++) {
      chart_bars.push([]);
    }
    for (const other of all_primes) {
      const bar = Math.floor((entropy_list[other] - lowest) / (highest - lowest) * total_bars);
      chart_bars[Math.min(bar, total_bars - 1)].push(other);
    }
    chart_prime = prime;

    let tallest = 0;
    for (const bar of chart_bars) {
      tallest = Math.max(tallest, bar.length);
    }
    let html = "";
    for (const bar of chart_bars) {
      // at least 3% so that we can still see (and hover over) the small bars
      const height = bar.length == 0 ? 0 : Math.max(3, 100 * bar.length / tallest);
      html += `<i class="${bar.includes(prime) ? "you" : ""}" style="height:${height.toFixed(1)}%"></i>`;
    }
    find(".pm-bars").innerHTML = html;
    show_chart_prime();
  }

  function show_example(number, prime) {
    const bars = find(".pm-bars");
    const example = find(".pm-example");
    example.innerHTML = `<b>${prime_list[prime]}</b> ${show_bits(entropy_list[prime])} bits`;

    // write it above the bar. moving it back by the same percent keeps it inside of the chart
    const middle = 100 * (number + 0.5) / total_bars;
    example.style.left = middle + "%";
    example.style.transform = "translateX(-" + middle + "%)";
    for (let i = 0; i < total_bars; i++) {
      bars.children[i].classList.toggle("over", i == number);
    }
  }

  function show_chart_prime() {
    const number = chart_bars.findIndex(bar => bar.includes(chart_prime));
    show_example(number, chart_prime);
  }

  function hover_over_chart(event) {
    const area = find(".pm-bars").getBoundingClientRect();
    const number = Math.floor((event.clientX - area.left) / area.width * total_bars);
    const bar = chart_bars[number];
    if (bar == undefined || bar.length == 0 || bar.includes(chart_prime)) {
      show_chart_prime();
    } else {
      show_example(number, bar[Math.floor(bar.length / 2)]);
    }
  }


  // ---- full lists ----

  function draw_lists(prime) {
    // sort primes from the most to the least information
    // each row is [prime, bits]
    function get_sorted_rows(primes) {
      const sorted_primes = primes.slice().sort((a, b) => entropy_list[b] - entropy_list[a] || a - b);
      return sorted_primes.map(i => [prime_list[i], entropy_list[i]]);
    }

    const all_rows = get_sorted_rows(all_primes);
    if (guesses.length == 0) {
      draw_second_guesses(prime);
      draw_list("two", "See full list of first guesses", "Bits each one gives on average.", all_rows, all_rows);
    } else {
      const possible_rows = get_sorted_rows(possible_primes);
      draw_list("one", `See full list of the ${show_count(possible_primes.length)} primes that could be the answer`, "Bits each one gives on average with these colors.", possible_rows, possible_rows);
      draw_list("two", `See full list of ${guess_names[guesses.length]} guesses`, "Bits each one gives on average with these colors, even if it can't be the answer.", all_rows, all_rows);
    }
  }

  function draw_second_guesses(prime) {
    const list = find("[data-list=one]");
    const title = `See full list of second guesses after ${prime_list[prime]}`;
    list.hidden = (first_entropies == null);
    list.querySelector("summary").textContent = title;
    if (list.hidden || !list.open) {
      return;
    }
    if (typeof second_guess_data == "undefined") {
      // this file is bigger, so we only get it when somebody opens the list
      if (!asked_for_seconds) {
        asked_for_seconds = true;
        draw_list("one", title, "Loading.", [], null); // so that an old list doesn't stay here
        load_script("primel/seconds.js", draw_advice);
      }
      return;
    }

    const top_and_bottom = [first_guess_data.second_prime[prime]];
    for (const name of ["second_best", "third_best", "third_worst", "second_worst", "worst"]) {
      top_and_bottom.push(second_guess_data[name][prime]);
    }
    const first_entropy = get_entropy(get_count_bucket(prime, all_primes), all_primes.length);
    const first_outcomes = get_outcome_list(prime);
    const rows = [];
    for (const second_prime of top_and_bottom) {
      const total = get_total_entropy(first_outcomes, prime_list.indexOf(second_prime));
      rows.push([second_prime, total - first_entropy]);
    }

    // the top 3 and bottom 3 are saved, but all of them takes a few seconds to calculate
    if (list.querySelectorAll("details")[2].open) {
      calculate_second_rows(prime);
    }
    const text = "Bits each one adds on average, whatever the colors are.";
    if (second_rows_prime == prime && second_rows != null) {
      draw_list("one", title, text, second_rows, second_rows);
    } else {
      draw_list("one", title, text, rows, null);
    }
  }

  function calculate_second_rows(prime) {
    if (second_rows_prime == prime) {
      return; // we already have it, or it's on its way
    }
    second_rows_prime = prime;
    second_rows = null;
    if (second_worker != null) {
      second_worker.terminate();
    }
    second_worker = new Worker("primel/worker.js");
    second_worker.onmessage = function(event) {
      const first_entropy = get_entropy(get_count_bucket(prime, all_primes), all_primes.length);
      const total_entropy_list = event.data.total_entropy_list;
      const second_primes = all_primes.filter(other => other != prime);
      second_primes.sort((a, b) => total_entropy_list[b] - total_entropy_list[a] || a - b);
      second_rows = second_primes.map(i => [prime_list[i], total_entropy_list[i] - first_entropy]);
      if (entropy_list != null) draw_advice();
    };
    second_worker.postMessage({ first_guess: prime });
  }

  function draw_list(name, title, text, rows, all_rows) {
    const list = find(`[data-list=${name}]`);
    const [top, bottom, all] = list.querySelectorAll("details");
    list.hidden = false;
    list.querySelector("summary").textContent = title;
    list.querySelector("p").textContent = text;

    // 3 decimals here because the best ones are really close to each other
    function get_row(row) {
      const width = Math.max(0.5, 100 * row[1] / rows[0][1]);
      return `<li><button type="button" data-do="use" data-prime="${row[0]}">${row[0]}</button><i><b style="width:${width.toFixed(1)}%"></b></i><span>${show_decimals(row[1])}</span></li>`;
    }
    top.querySelector("ol").innerHTML = rows.slice(0, 3).map(get_row).join("");
    bottom.querySelector("ol").innerHTML = rows.slice(3).slice(-3).map(get_row).join("");
    bottom.hidden = rows.length <= 3;
    all.hidden = all_rows != null && all_rows.length <= 6; // then we can already see all of them

    // it's a long list, so only draw it when it's open and something changed
    const version = request + title + (all_rows != null);
    if (!all.open || all.dataset.version == version) {
      return;
    }
    all.dataset.version = version;
    if (all_rows == null) {
      all.querySelector("ol").innerHTML = "<li>Working it out, this takes a few seconds.</li>";
    } else {
      all.querySelector("ol").innerHTML = all_rows.map(row => `<li><b>${row[0]}</b> <span>${show_decimals(row[1])}</span></li>`).join("");
    }
  }

  function show_decimals(bits) {
    return Math.max(0, bits).toFixed(3);
  }


  // ---- clicks and typing ----

  box.addEventListener("click", function(event) {
    const button = event.target.closest("[data-do]");
    if (button == null) {
      return;
    }
    const action = button.dataset.do;
    if (action == "new") {
      new_game();
    } else if (action == "undo") {
      undo();
    } else if (action == "mode" && button.dataset.mode != mode) {
      mode = button.dataset.mode;
      new_game();
    } else if (action == "use") {
      typed = button.dataset.prime;
      painted = null;
      say("");
      draw_top();
      draw_input();
      draw_advice();
      find(".pm-go").focus({ preventScroll: true });
    } else if (action == "paint") {
      // grey, yellow, green, then back to grey
      const spot = Number(button.dataset.spot);
      painted[spot] = (painted[spot] + 1) % 3;
      draw_input();
      find(`[data-spot="${spot}"]`).focus({ preventScroll: true });
    }
  });

  find(".pm-entry").addEventListener("submit", function(event) {
    event.preventDefault();
    submit();
  });

  input.addEventListener("input", function() {
    typed = input.value.replace(/\D/g, "").slice(0, 5); // only keep the digits
    say("");
    draw_input();
    draw_advice();
  });

  input.addEventListener("focus", function() {
    setTimeout(() => input.setSelectionRange(5, 5)); // always type at the end
  });

  // opening or closing one of the lists
  box.addEventListener("toggle", function() {
    if (entropy_list != null) draw_advice();
  }, true);

  find(".pm-chart").addEventListener("pointermove", hover_over_chart);
  find(".pm-chart").addEventListener("pointerdown", hover_over_chart);
  find(".pm-chart").addEventListener("pointerleave", function(event) {
    if (event.pointerType == "mouse") show_chart_prime(); // on a phone it stays until you tap again
  });

  new_game();
}

function load_script(file, when_done) {
  // when_done also runs if the file is missing, the solver is just slower without it
  const script = document.createElement("script");
  script.src = file;
  script.onload = () => when_done();
  script.onerror = () => when_done();
  document.head.append(script);
}

// wait until somebody opens the Projects tab
let primel_started = false;

function open_primel() {
  if (location.hash == "#projects" && !primel_started) {
    primel_started = true;
    load_script("primel/data.js", start_primel);
  }
}

window.addEventListener("hashchange", open_primel);
open_primel();
