// Every animal there is, by name.
#pragma once
#include "rex.hpp"
#include "rex-skin.hpp"
#include "hadro.hpp"
#include "trike.hpp"
#include "sauropod.hpp"
static Animal pick(const string& n) { if (n == "rex") return rexAnimal(); if (n == "hadro") return hadroAnimal(); if (n == "trike") return trikeAnimal(); if (n == "sauropod") return sauropodAnimal(); fprintf(stderr, "no such animal: %s\n", n.c_str()); exit(1); }
