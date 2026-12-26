// runs the slow functions in the background so the page doesn't freeze
importScripts("engine.js");

onmessage = function(event) {
  const data = event.data;
  if (data.first_guess != undefined) {
    postMessage({ total_entropy_list: get_total_entropy_list(data.first_guess) });
  } else {
    postMessage({ request: data.request, entropy_list: get_entropy_list(data.possible_primes) });
  }
};
