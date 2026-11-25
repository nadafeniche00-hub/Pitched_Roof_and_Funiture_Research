// Written by pipeline/oracle/msd/fit_type_priors.py from the MSD calibration. Do not edit by hand.
export const TYPE_PRIORS = {
 "source": "Modified Swiss Dwellings v2 (Kaggle), residential units only; polygons in metres",
 "rooms_used": 127908,
 "model": "log-normal over the net area per room type; share = how common the type is",
 "types": {
  "bath": {
   "n": 27745,
   "share": 0.2608,
   "mu": 1.335,
   "sigma": 0.4378,
   "median_m2": 3.8
  },
  "bedroom": {
   "n": 41894,
   "share": 0.3938,
   "mu": 2.6624,
   "sigma": 0.2343,
   "median_m2": 14.33
  },
  "kitchen": {
   "n": 17808,
   "share": 0.1674,
   "mu": 2.0732,
   "sigma": 0.347,
   "median_m2": 7.95
  },
  "living": {
   "n": 13381,
   "share": 0.1258,
   "mu": 3.3185,
   "sigma": 0.298,
   "median_m2": 27.62
  },
  "storage": {
   "n": 5567,
   "share": 0.0523,
   "mu": 0.802,
   "sigma": 0.822,
   "median_m2": 2.23
  }
 }
};
