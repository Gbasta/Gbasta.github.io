// same functions as in the Primel Solver notebook, but in JavaScript so they run on the website

// get all five digit primes
const prime_list = [];
for (let j = 10000; j < 100000; j++) {
  let is_prime = true;
  for (let i = 2; i * i <= j; i++) {
    if (j % i == 0) {
      is_prime = false;
      break;
    }
  }
  if (is_prime) {
    prime_list.push(j);
  }
}

// split each prime into individual digits
const digits_list = [];
for (const prime of prime_list) {
  digits_list.push(String(prime).split("").map(Number));
}

// for the base-3 math, there are 3^5 = 243 possible outcomes
const powers = [81, 27, 9, 3, 1];
const all_green = 242;

// how many of each digit (0 to 9) are left over in a prime, used in get_outcome
const digits_left = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

// note: a guess or a prime below is always its position in prime_list

function get_outcome(guess, prime) {
  // compare our guess to a prime for green, yellow, or grey
  // 2 for greens (same number in same spot), 1 for yellows (number is in a diff spot)
  // and 0 for greys (number isn't in the prime, or all of them are used up already)
  // returns the index of that outcome using base-3 math

  const guess_digits = digits_list[guess];
  const prime_digits = digits_list[prime];
  let index = 0;

  // greens first, and count which digits of the prime are left over
  for (let j = 0; j < 5; j++) {
    if (guess_digits[j] == prime_digits[j]) {
      index += 2 * powers[j];
    } else {
      digits_left[prime_digits[j]] += 1;
    }
  }

  // then yellows, but only if that digit is still left over
  for (let j = 0; j < 5; j++) {
    if (guess_digits[j] != prime_digits[j] && digits_left[guess_digits[j]] > 0) {
      index += powers[j];
      digits_left[guess_digits[j]] -= 1;
    }
  }

  // reset the counts for the next prime
  for (let j = 0; j < 5; j++) {
    digits_left[prime_digits[j]] = 0;
  }
  return index;
}

function get_count_bucket(guess, possible_primes) {
  // count the amount of times every outcome happens for a given guess
  const count_bucket = new Array(243).fill(0);
  for (const prime of possible_primes) {
    count_bucket[get_outcome(guess, prime)] += 1;
  }
  return count_bucket;
}

function get_entropy(count_bucket, total) {
  // average information of a guess, the sum of p * log(1/p)
  let entropy = 0;
  for (const count of count_bucket) {
    if (count != 0) {
      entropy += count / total * Math.log2(total / count);
    }
  }
  return Math.round(entropy * 10 ** 10) / 10 ** 10; // rounding so that ties are actually ties
}

function get_average_left(count_bucket, total) {
  // how many primes are left on average after a guess
  let average = 0;
  for (const count of count_bucket) {
    average += count / total * count;
  }
  return average;
}

function get_entropy_list(possible_primes) {
  // entropy of every prime as our next guess
  const entropy_list = [];
  for (let guess = 0; guess < prime_list.length; guess++) {
    const count_bucket = get_count_bucket(guess, possible_primes);
    entropy_list.push(get_entropy(count_bucket, possible_primes.length));
  }
  return entropy_list;
}

function get_outcome_list(guess) {
  // outcome of our guess for every prime
  const outcome_list = [];
  for (let prime = 0; prime < prime_list.length; prime++) {
    outcome_list.push(get_outcome(guess, prime));
  }
  return outcome_list;
}

// counts for two guesses together, there are 243 * 243 possible outcomes
const two_guess_bucket = new Array(243 * 243).fill(0);

function get_total_entropy(first_outcomes, second_guess) {
  // entropy of a first and a second guess together, whatever the colors are
  // first_outcomes is the outcome list of the first guess
  const total = prime_list.length;
  const outcomes = [];
  for (let prime = 0; prime < total; prime++) {
    const outcome = first_outcomes[prime] * 243 + get_outcome(second_guess, prime);
    outcomes.push(outcome);
    two_guess_bucket[outcome] += 1;
  }

  // most outcomes never happen, so only go through the ones that did
  let entropy = 0;
  for (const outcome of outcomes) {
    const count = two_guess_bucket[outcome];
    if (count != 0) {
      entropy += count / total * Math.log2(total / count);
      two_guess_bucket[outcome] = 0; // done with this one, and ready for the next guess
    }
  }
  return Math.round(entropy * 10 ** 10) / 10 ** 10;
}

function get_total_entropy_list(first_guess) {
  // total entropy of our first guess with every second guess
  const first_outcomes = get_outcome_list(first_guess);
  const total_entropy_list = [];
  for (let guess = 0; guess < prime_list.length; guess++) {
    total_entropy_list.push(get_total_entropy(first_outcomes, guess));
  }
  return total_entropy_list;
}

function get_primes_in_outcome(guess, outcome, possible_primes) {
  // primes that are left once we see the outcome of our guess
  const primes_in_outcome = [];
  for (const prime of possible_primes) {
    if (get_outcome(guess, prime) == outcome) {
      primes_in_outcome.push(prime);
    }
  }
  return primes_in_outcome;
}

function get_closest_prime(number) {
  // if two primes are equally close, this keeps the smaller one
  let closest = 0;
  for (let i = 0; i < prime_list.length; i++) {
    if (Math.abs(prime_list[i] - number) < Math.abs(prime_list[closest] - number)) {
      closest = i;
    }
  }
  return closest;
}

function get_factors(number) {
  const factors = [];
  for (let i = 2; i * i <= number; i++) {
    while (number % i == 0) {
      factors.push(i);
      number = number / i;
    }
  }
  if (number > 1) {
    factors.push(number);
  }
  return factors;
}
